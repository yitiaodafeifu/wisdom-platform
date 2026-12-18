/* ==========================================================================
   个人智慧平台 · Web 交互层、极光渲染引擎与 11 模块完整视图
   ========================================================================== */
(function () {
  'use strict';

  const D = window.WisdomData;
  let state = D.loadState();
  let activeTab = 'today';
  let reorderMode = false;
  let activeModal = null; // { type, id }
  let aiDraft = '';
  let aiSending = false;
  let fitnessTimer = { running: false, seconds: 0, interval: null };
  let wardrobePhoto = null; // 待录入单品的照片 dataURL
  let fitnessSearch = { q: '', group: '全部' };
  const PET_APPEARANCES = [
    { key: 'blob', label: '团子', emoji: '🫧' },
    { key: 'dragon', label: '奶龙', emoji: '🐉' },
    { key: 'cat', label: '小猫', emoji: '🐱' },
    { key: 'dog', label: '小狗', emoji: '🐶' },
  ];
  let flippedCards = new Set();
  let petUi = {
    mood: 'idle', // idle | happy | eating
    bubble: '',
    bubbleTimer: null,
    menuOpen: false,
    blink: false,
    dragging: false,
    moodTimer: null,
    celebrateKey: '',
    celebrateAt: 0,
  };
  let pomo = { running: false, paused: false, remaining: 25 * 60, interval: null, zenOpen: false };
  const POMO_TOTAL_SECONDS = 25 * 60;
  const FOCUS_SPACE_ACTIVE_KEY = 'wisdom_focus_active_v1';
  let rainNoise = { playing: false, src: null, gain: null };
  let breathState = { active: false, timer: null, phase: 'inhale', label: '准备吸气', cycles: 0 };
  let fxApi = { burst: () => {}, ripple: () => {} };
  let audioCtx = null;
  let runTracker = {
    active: false, paused: false, simulated: false,
    watchId: null, timer: null, theta: 0,
    points: [], distanceM: 0, elapsedSec: 0,
    viewRunId: null,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg) {
    const stack = $('#toast-stack');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-6px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  function commit(reRender = true) {
    D.saveState(state);
    if (reRender) renderAll();
  }

  /* ---------- 轻柔玻璃水滴微音效（纯 Web Audio 合成，零外部资源） ---------- */
  function playTone(kind = 'pop') {
    if (window.__wrModeMute === true) return;
    if (!state.soundEnabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const playNote = (freq, start, dur, vol = 0.045) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.12, start + dur);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(vol, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      };

      if (kind === 'celebrate') {
        playNote(587.33, now, 0.14, 0.045); // D5
        playNote(739.99, now + 0.07, 0.16, 0.045); // F#5
        playNote(880.0, now + 0.14, 0.24, 0.05); // A5
      } else if (kind === 'pet') {
        playNote(659.25, now, 0.12, 0.04);
        playNote(783.99, now + 0.08, 0.18, 0.04);
      } else {
        playNote(523.25, now, 0.09, 0.032);
      }
    } catch (_) {}
  }

  /* ---------- 粒子烟花与极光水波画布 ---------- */
  function initFxCanvas() {
    const canvas = $('#fx-canvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = 1;
    const particles = [];
    const ripples = [];

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();

    let fxRaf = 0;
    function fxKick() {
      if (fxRaf || document.hidden) return;
      if (!particles.length && !ripples.length) return;
      fxRaf = requestAnimationFrame(loop);
    }
    fxApi.burst = (x, y, colors = ['#6b57d6', '#0e7490', '#f472b6', '#34d399', '#fbbf24']) => {
      const cx = x ?? w * 0.5;
      const cy = y ?? h * 0.5;
      for (let i = 0; i < 20; i++) {
        const ang = (Math.PI * 2 * i) / 20 + (Math.random() - 0.5) * 0.4;
        const spd = 2.2 + Math.random() * 4.4;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.5,
          r: 2.5 + Math.random() * 3.5,
          life: 1,
          decay: 0.02 + Math.random() * 0.015,
          color: colors[i % colors.length],
        });
      }
      fxKick();
    };

    fxApi.ripple = (x, y) => {
      ripples.push({ x, y, r: 6, maxR: 78, life: 1 });
      fxKick();
    };

    function loop() {
      fxRaf = 0;
      if (document.hidden) return;
      ctx.clearRect(0, 0, w, h);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14;
        p.vx *= 0.98;
        p.life -= p.decay;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += (rp.maxR - rp.r) * 0.12;
        rp.life -= 0.032;
        if (rp.life <= 0) { ripples.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, rp.life * 0.35);
        ctx.strokeStyle = document.body.getAttribute('data-theme') === 'dark' ? '#38bdf8' : '#6b57d6';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (particles.length || ripples.length) fxKick();
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) fxKick(); });
  }

  /* ---------- 图标库（统一圆角线性矢量 SVG） ---------- */
  const ICONS = {
    sun: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/></svg>',
    meal: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>',
    fitness: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6.5 6.5 11 11"/><path d="m21 21-1-1"/><path d="m3 3 1 1"/><path d="m18 22 4-4"/><path d="m2 6 4-4"/><path d="m3 10 7-7"/><path d="m14 21 7-7"/></svg>',
    sport: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 8L9 4l-3 8H2"/></svg>',
    sleep: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>',
    heart: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
    pill: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>',
    check: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></svg>',
    note: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
    school: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
    shirt: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/></svg>',
    game: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="6" x2="10" y1="12" y2="12"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="15" x2="15.01" y1="13" y2="13"/><line x1="18" x2="18.01" y1="11" y2="11"/><rect width="20" height="12" x="2" y="6" rx="2"/></svg>',
    water: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.7C8 7.6 6 11 6 14a6 6 0 0 0 12 0c0-3-2-6.4-6-11.3z"/></svg>',
    star: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>',
  };

  function iconChipHtml(iconKey, color) {
    const svg = ICONS[iconKey] || ICONS.star;
    return `
      <div class="icon-chip" style="background:linear-gradient(145deg, ${color}24, ${color}3b); color:${color}; --chip-shadow:${color}40;">
        ${svg}
      </div>
    `;
  }

  function svgRingHtml(pct, color, size = 64, stroke = 6.5, centerTop = '', centerSub = '') {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const clamped = pct === null ? 0 : Math.max(0, Math.min(1, pct));
    const offset = c * (1 - clamped);
    return `
      <div style="position:relative;width:${size}px;height:${size}px;flex-shrink:0;">
        <svg class="svg-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
          <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" />
          ${clamped > 0 ? `<circle class="ring-fill" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${color}" stroke-width="${stroke}" stroke-dasharray="${c}" stroke-dashoffset="${offset}" />` : ''}
        </svg>
        <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;">
          ${centerTop ? `<span style="font-size:${Math.round(size * 0.25)}px;font-weight:800;line-height:1;">${esc(centerTop)}</span>` : ''}
          ${centerSub ? `<span style="font-size:${Math.round(size * 0.15)}px;color:var(--text-tertiary);margin-top:2px;">${esc(centerSub)}</span>` : ''}
        </div>
      </div>
    `;
  }

  /* ---------- 极光流体背景 + 鼠标光学视差 ---------- */
  function initAuroraCanvas() {
    const canvas = $('#aurora-canvas');
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = 1;
    let mx = 0.5, my = 0.5;
    let tx = 0.5, ty = 0.5;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', (e) => {
      tx = e.clientX / Math.max(1, w);
      ty = e.clientY / Math.max(1, h);

      // 卡片高光追随光标 + 桌面端轻微 3D 透视倾斜
      const card = e.target.closest('.glass-card');
      if (card) {
        const rect = card.getBoundingClientRect();
        const lx = e.clientX - rect.left;
        const ly = e.clientY - rect.top;
        card.style.setProperty('--mx', `${lx}px`);
        card.style.setProperty('--my', `${ly}px`);
        if (card.classList.contains('interactive') && rect.width > 0 && rect.height > 0) {
          const rx = ((0.5 - ly / rect.height) * 4.2).toFixed(2);
          const ry = (((lx / rect.width) - 0.5) * 4.2).toFixed(2);
          card.style.setProperty('--rx', `${rx}deg`);
          card.style.setProperty('--ry', `${ry}deg`);
        }
      }

      // 小智伴生精灵眼珠追随光标
      const petBody = $('#pet-body');
      if (petBody && petBody.getBoundingClientRect) {
        const pr = petBody.getBoundingClientRect();
        const cx = pr.left + pr.width / 2;
        const cy = pr.top + pr.height / 2;
        const dx = Math.max(-3.2, Math.min(3.2, (e.clientX - cx) / 70));
        const dy = Math.max(-3.0, Math.min(3.0, (e.clientY - cy) / 70));
        petBody.style.setProperty('--px', `${dx.toFixed(2)}px`);
        petBody.style.setProperty('--py', `${dy.toFixed(2)}px`);
      }
    }, { passive: true });

    document.addEventListener('pointerout', (e) => {
      const card = e.target.closest && e.target.closest('.glass-card.interactive');
      if (card && (!e.relatedTarget || !card.contains(e.relatedTarget))) {
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
      }
    }, { passive: true });

    resize();
    let auroraRunning = false;
    function auroraShouldRun() {
      try {
        if (document.hidden) return false;
        if (document.body.classList.contains('wr-bg-white')) return false;
        var bg = document.documentElement.getAttribute('data-bg') || '';
        if (bg === 'white' || bg === 'wallpaper') return false;
        if (typeof window.__wrAppearanceDynWallpaperOn === 'function' && window.__wrAppearanceDynWallpaperOn()) return false;
      } catch (_) {}
      return true;
    }
    function kickAurora() {
      if (auroraRunning || !auroraShouldRun()) return;
      auroraRunning = true;
      requestAnimationFrame(draw);
    }

    // 气象粒子池（雨滴 / 雪花）
    const weatherParticles = Array.from({ length: 42 }, () => ({
      x: Math.random() * 1400,
      y: Math.random() * 900,
      len: 10 + Math.random() * 14,
      spd: 2 + Math.random() * 4,
      r: 1.5 + Math.random() * 2.5,
    }));

    function draw(ts) {
      if (!auroraShouldRun()) { auroraRunning = false; return; }
      const t = ts * 0.00022;
      mx += (tx - mx) * 0.04;
      my += (ty - my) * 0.04;

      const dark = document.body.getAttribute('data-theme') === 'dark';
      const phase = state.theme === 'auto' ? D.solarPhase() : (dark ? 'night' : 'day');
      const grad = ctx.createLinearGradient(0, 0, w, h);
      if (dark || phase === 'night') {
        grad.addColorStop(0, '#0b1020');
        grad.addColorStop(0.5, '#101830');
        grad.addColorStop(1, '#091624');
      } else if (phase === 'sunset') {
        grad.addColorStop(0, '#fbf3f2');
        grad.addColorStop(0.5, '#f7f2fb');
        grad.addColorStop(1, '#f3f6fb');
      } else if (phase === 'dawn') {
        grad.addColorStop(0, '#f4f8fc');
        grad.addColorStop(0.5, '#faf7f2');
        grad.addColorStop(1, '#eff7f8');
      } else {
        grad.addColorStop(0, '#f3f6fb');
        grad.addColorStop(0.5, '#f6f7fc');
        grad.addColorStop(1, '#eef7f9');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const px = (mx - 0.5) * 44;
      const py = (my - 0.5) * 34;

      const blobs = (dark || phase === 'night')
        ? [
            { x: w * (0.15 + 0.07 * Math.sin(t)) + px, y: h * (0.18 + 0.06 * Math.cos(t)) + py, r: Math.max(w, h) * 0.45, color: 'rgba(124, 92, 255, 0.24)' },
            { x: w * (0.82 + 0.06 * Math.cos(t * 0.8)) - px, y: h * (0.20 + 0.07 * Math.sin(t * 0.9)) + py, r: Math.max(w, h) * 0.42, color: 'rgba(34, 211, 238, 0.18)' },
            { x: w * (0.22 + 0.05 * Math.sin(t * 0.7 + 2)) + px, y: h * (0.82 + 0.05 * Math.cos(t * 0.6)) - py, r: Math.max(w, h) * 0.44, color: 'rgba(244, 114, 182, 0.14)' },
            { x: w * (0.78 + 0.06 * Math.cos(t * 0.6 + 1)) - px, y: h * (0.78 + 0.06 * Math.sin(t * 0.7)) - py, r: Math.max(w, h) * 0.44, color: 'rgba(56, 189, 248, 0.18)' },
          ]
        : phase === 'sunset'
        ? [
            { x: w * (0.15 + 0.06 * Math.sin(t)) + px, y: h * (0.16 + 0.05 * Math.cos(t)) + py, r: Math.max(w, h) * 0.48, color: 'rgba(255, 195, 175, 0.54)' },
            { x: w * (0.85 + 0.05 * Math.cos(t * 0.8)) - px, y: h * (0.20 + 0.06 * Math.sin(t * 0.8)) + py, r: Math.max(w, h) * 0.44, color: 'rgba(208, 182, 255, 0.48)' },
            { x: w * (0.18 + 0.05 * Math.sin(t * 0.6 + 2)) + px, y: h * (0.82 + 0.04 * Math.cos(t * 0.6)) - py, r: Math.max(w, h) * 0.42, color: 'rgba(255, 222, 188, 0.45)' },
            { x: w * (0.78 + 0.05 * Math.sin(t * 0.7 + 1)) - px, y: h * (0.76 + 0.05 * Math.cos(t * 0.7 + 1)) - py, r: Math.max(w, h) * 0.45, color: 'rgba(176, 218, 255, 0.42)' },
          ]
        : [
            { x: w * (0.12 + 0.06 * Math.sin(t)) + px, y: h * (0.14 + 0.05 * Math.cos(t)) + py, r: Math.max(w, h) * 0.46, color: 'rgba(203, 184, 255, 0.52)' },
            { x: w * (0.86 + 0.05 * Math.cos(t * 0.8)) - px, y: h * (0.18 + 0.06 * Math.sin(t * 0.8)) + py, r: Math.max(w, h) * 0.44, color: 'rgba(169, 239, 232, 0.48)' },
            { x: w * (0.14 + 0.05 * Math.sin(t * 0.6 + 2)) + px, y: h * (0.84 + 0.04 * Math.cos(t * 0.6)) - py, r: Math.max(w, h) * 0.42, color: 'rgba(255, 211, 194, 0.45)' },
            { x: w * (0.80 + 0.05 * Math.sin(t * 0.7 + 1)) - px, y: h * (0.78 + 0.05 * Math.cos(t * 0.7 + 1)) - py, r: Math.max(w, h) * 0.45, color: 'rgba(184, 220, 255, 0.48)' },
          ];

      for (const b of blobs) {
        const rg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        rg.addColorStop(0, b.color);
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 动态气象微粒子（下雨 / 降雪时轻柔飘落）
      const cond = state.weather?.condition || '';
      const isRain = cond.includes('雨') || (state.weather?.precip || 0) >= 60;
      const isSnow = cond.includes('雪');
      if (isRain || isSnow) {
        ctx.save();
        for (const wp of weatherParticles) {
          if (isSnow) {
            wp.y += wp.spd * 0.38;
            wp.x += Math.sin(ts * 0.001 + wp.y * 0.02) * 0.6;
            if (wp.y > h) { wp.y = -10; wp.x = Math.random() * w; }
            ctx.fillStyle = dark ? 'rgba(255,255,255,0.35)' : 'rgba(148,163,184,0.45)';
            ctx.beginPath();
            ctx.arc(wp.x % Math.max(1, w), wp.y, wp.r, 0, Math.PI * 2);
            ctx.fill();
          } else {
            wp.y += wp.spd * 2.1;
            wp.x -= wp.spd * 0.35;
            if (wp.y > h) { wp.y = -20; wp.x = Math.random() * w; }
            if (wp.x < 0) wp.x = w;
            ctx.strokeStyle = dark ? 'rgba(125,211,252,0.22)' : 'rgba(14,116,144,0.16)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(wp.x % Math.max(1, w), wp.y);
            ctx.lineTo((wp.x % Math.max(1, w)) - 3, wp.y + wp.len);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      requestAnimationFrame(draw);
    }
    window.addEventListener('wr:background-changed', kickAurora);
    window.addEventListener('wr:layout-changed', kickAurora);
    window.addEventListener('wr:theme-changed', kickAurora);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) kickAurora(); });
    kickAurora();
  }

  /* ---------- 主题与音效按钮同步 ---------- */
  function applyTheme() {
    const resolved = D.resolveTheme(state);
    document.body.setAttribute('data-theme', resolved);
    const isDark = resolved === 'dark';
    $('#theme-icon-sun').classList.toggle('hidden', isDark);
    $('#theme-icon-moon').classList.toggle('hidden', !isDark);
    const onIco = $('#sound-icon-on');
    const offIco = $('#sound-icon-off');
    if (onIco && offIco) {
      onIco.classList.toggle('hidden', !state.soundEnabled);
      offIco.classList.toggle('hidden', !!state.soundEnabled);
    }
  }

  /* ---------- 首页「今天」渲染 ---------- */
  function greetingText(hour) {
    if (hour < 5) return '这么晚还没休息，辛苦啦';
    if (hour < 11) return '早安，今天也要照顾好自己';
    if (hour < 13) return '中午好，记得好好吃饭';
    if (hour < 18) return '下午好，别太累了';
    if (hour < 23) return '晚上好，慢慢收个尾吧';
    return '夜深了，该睡了哦';
  }

  /* ---------- 首页「今天」：减负版（task-009） ----------
     首屏顺序：日期与问候 → 今天先做（唯一重点）→ 记一笔 → 至多两条后续事项（014 续接挂载点 + 可配置的回顾入口）。
     完整模块目录、统计、历史归档、报告与快记编辑器分别交给「模块」「回顾」和「记一笔」弹层，
     本函数不再渲染旧版 hero、指标条、时间轴、Bento 模块流。 */
  const HOME_REVIEW_ENTRY_KEY = 'wisdom_home_review_entry_v1';
  function homeReviewEntryEnabled() {
    try { return localStorage.getItem(HOME_REVIEW_ENTRY_KEY) !== '0'; } catch (_) { return true; }
  }
  const HOME_CONTINUE_ENABLED_KEY = 'wisdom_home_continue_enabled_v1';
  function homeContinueEnabled() {
    try { return localStorage.getItem(HOME_CONTINUE_ENABLED_KEY) !== '0'; } catch (_) { return true; }
  }
  // task-014：记录最近交互过的待办（按当前账号/本地身份分开保存），供首页续接使用
  const RECENT_TASKS_KEY = 'wisdom_recent_tasks_v1';
  function recentTaskOwnerKey() {
    try {
      if (!localStorage.getItem('wisdom_auth_token_v1')) return '__local__';
      return String(localStorage.getItem('wisdom_auth_email_v1') || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function markRecentTask(id) {
    if (!id) return;
    try {
      const owner = recentTaskOwnerKey();
      let data = null;
      try { data = JSON.parse(localStorage.getItem(RECENT_TASKS_KEY) || 'null'); } catch (_) { data = null; }
      if (!data || data.version !== 1 || typeof data.byOwner !== 'object' || !data.byOwner) data = { version: 1, byOwner: {} };
      const arr = Array.isArray(data.byOwner[owner]) ? data.byOwner[owner] : [];
      data.byOwner[owner] = [{ id: String(id), at: Date.now() }].concat(arr.filter(x => x && String(x.id) !== String(id))).slice(0, 12);
      localStorage.setItem(RECENT_TASKS_KEY, JSON.stringify(data));
    } catch (_) {}
    try { if (typeof window.__wrRefreshHomeContinue === 'function') window.__wrRefreshHomeContinue(); } catch (_) {}
  }
  window.__wrMarkRecentTask = markRecentTask;
  // task-016：读取当前身份下某条待办的有效排期（只读既有日程存储，用于待办行展示）
  function taskCurrentOwnerKey() {
    try {
      if (!localStorage.getItem('wisdom_auth_token_v1')) return '__local__';
      return String(localStorage.getItem('wisdom_auth_email_v1') || 'account').trim().toLowerCase() || 'account';
    } catch (_) { return '__local__'; }
  }
  function taskActiveSchedule(taskId) {
    if (!taskId) return null;
    try {
      var evs = JSON.parse(localStorage.getItem('wisdom_schedule_events_v1') || '[]');
      if (!Array.isArray(evs)) return null;
      var owner = taskCurrentOwnerKey();
      var list = evs.filter(function (e) {
        return e && typeof e === 'object' && !e.cancelledAt && String(e.taskId || '') === String(taskId) && ((e.taskOwner || '__local__') === owner);
      }).sort(function (a, b) { return String(a.startAt || '').localeCompare(String(b.startAt || '')); });
      return list[0] || null;
    } catch (_) { return null; }
  }
  function taskScheduleLabel(ev) {
    try {
      var s = new Date(ev.startAt), e = new Date(ev.endAt);
      if (isNaN(s.getTime())) return '已排期';
      var p2 = function (n) { return n < 10 ? '0' + n : '' + n; };
      var day = (s.getMonth() + 1) + '-' + p2(s.getDate());
      var t1 = p2(s.getHours()) + ':' + p2(s.getMinutes());
      var t2 = isNaN(e.getTime()) ? '' : p2(e.getHours()) + ':' + p2(e.getMinutes());
      var same = isNaN(e.getTime()) || (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth() && s.getDate() === e.getDate());
      return '已排期 ' + day + ' ' + t1 + (t2 ? ('–' + (same ? t2 : '次日 ' + t2)) : '');
    } catch (_) { return '已排期'; }
  }
  function readLocalJsonSafe(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (_) { return fallback; }
  }
  function homePad2(n) { return n < 10 ? '0' + n : '' + n; }
  function homeClock(ms) { const d = new Date(ms); return homePad2(d.getHours()) + ':' + homePad2(d.getMinutes()); }
  function homeDayKey(d) { return d.getFullYear() + '-' + homePad2(d.getMonth() + 1) + '-' + homePad2(d.getDate()); }
  function homeFmtSpan(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ' 分' + (r ? ' ' + r + ' 秒' : '');
  }
  function homeFmtRemain(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return homePad2(Math.floor(s / 60)) + ':' + homePad2(s % 60);
  }

  // 今日重点：进行中 → 已明确逾期 → 今天下一项有时间的 → 今天仍需处理的未完成待办
  // 同类优先最近时间（与此刻距离更近者优先），时间缺失时沿用源列表顺序并展示原状态；
  // 以「来源类型 + 记录 ID」去重，同一记录只出现一次。
  function buildTodayFocus(now) {
    const today = D.todayKey();
    const nowMs = now.getTime();
    const cands = [];
    const seen = new Set();
    let seq = 0;
    const push = (kind, id, c) => {
      const dedupKey = kind + ':' + id;
      if (seen.has(dedupKey)) return;
      seen.add(dedupKey);
      c.kind = kind; c.id = id; c.seq = seq++;
      cands.push(c);
    };

    // 1) 仍在进行（或已暂停待恢复）的专注会话
    const fa = readLocalJsonSafe(FOCUS_SPACE_ACTIVE_KEY, null);
    if (fa && typeof fa === 'object' && fa.id && Number.isFinite(Number(fa.plannedMs))) {
      const plannedMs = Math.max(60000, Number(fa.plannedMs));
      const acc = Math.max(0, Number(fa.accumulatedMs) || 0);
      const running = fa.running === true;
      const segStart = Number(fa.segmentStartedAt);
      const seg = (running && Number.isFinite(segStart)) ? Math.max(0, nowMs - segStart) : 0;
      const elapsed = Math.min(plannedMs, acc + seg);
      const rem = Math.max(0, plannedMs - elapsed);
      const timeUp = fa.timeUp === true || (running && elapsed >= plannedMs);
      const label = String(fa.label || '').trim().replace(/\s+/g, ' ').slice(0, 40) || '未命名专注';
      let meta;
      if (timeUp) meta = '专注计时已到 · 等待你确认保存或结束';
      else if (running) meta = '专注进行中 · 已专注 ' + homeFmtSpan(elapsed) + ' · 剩余 ' + homeFmtRemain(rem);
      else meta = '专注已暂停 · 已专注 ' + homeFmtSpan(elapsed) + '，点击继续或结束';
      push('focus', String(fa.id), {
        rank: 1, sub: 0, timeMs: (running && Number.isFinite(segStart)) ? segStart : nowMs,
        title: '继续「' + label + '」', meta,
        source: '专注记录', cta: '回到专注', action: 'focus', badge: running && !timeUp ? '进行中' : '已暂停',
      });
    }

    // 2) 日程（一次性日程，未取消）与 3) 待办
    const evs = readLocalJsonSafe('wisdom_schedule_events_v1', []);
    if (Array.isArray(evs)) {
      evs.forEach(raw => {
        if (!raw || typeof raw !== 'object' || raw.cancelledAt) return;
        const id = String(raw.id || '').slice(0, 80);
        if (!id) return;
        const sMs = Date.parse(raw.startAt || '');
        if (!Number.isFinite(sMs)) return; // 发生时间缺失：不伪造时间，不进入首页重点
        let eMs = Date.parse(raw.endAt || '');
        if (!Number.isFinite(eMs) || eMs < sMs) eMs = sMs + 60 * 60000;
        if (homeDayKey(new Date(sMs)) !== today) return;
        const title = String(raw.title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '未命名日程';
        const range = homeClock(sMs) + '–' + homeClock(eMs);
        if (sMs <= nowMs && eMs >= nowMs) {
          push('event', id, {
            rank: 1, sub: 1, timeMs: sMs, title,
            meta: '日程 · ' + range + ' · 正在进行', source: '日程记录',
            cta: '查看日程', action: 'schedule', badge: '进行中',
          });
        } else if (sMs > nowMs) {
          push('event', id, {
            rank: 3, timeMs: sMs, title,
            meta: '日程 · ' + range + ' 开始', source: '日程记录',
            cta: '查看日程', action: 'schedule', badge: '接下来',
          });
        }
      });
    }

    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    tasks.forEach(t => {
      if (!t || t.done || t.archived) return;
      const id = String(t.id || '');
      if (!id) return;
      const title = String(t.title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || '未命名待办';
      const dueMs = (t.dueAt != null && t.dueAt !== '') ? Date.parse(t.dueAt) : NaN;
      if (Number.isFinite(dueMs)) {
        const day = homeDayKey(new Date(dueMs));
        if (dueMs < nowMs) {
          push('task', id, {
            rank: 2, timeMs: dueMs, title,
            meta: '待办 · 原定 ' + (day === today ? '' : day.slice(5) + ' ') + homeClock(dueMs) + ' 截止 · 已逾期',
            source: '待办记录', cta: '打开待办', action: 'task', badge: '已逾期',
          });
          return;
        }
        if (day === today) {
          push('task', id, {
            rank: 3, timeMs: dueMs, title,
            meta: '待办 · ' + homeClock(dueMs) + ' 截止', source: '待办记录',
            cta: '打开待办', action: 'task', badge: '接下来',
          });
        }
        return; // 明天及以后截止的待办不属于今天
      }
      // 到期时间缺失：展示原状态「未设置截止时间」，归入今天仍需处理的未完成待办（保持源列表顺序）
      push('task', id, {
        rank: 4, timeMs: NaN, title,
        meta: '待办 · 未设置截止时间 · 今天待处理', source: '待办记录',
        cta: '打开待办', action: 'task', badge: '待处理',
      });
    });

    let modePref = '';
    try { modePref = String(window.__wrModeFocusPref && window.__wrModeFocusPref() || ''); } catch (_) {}
    const modeScore = (c) => {
      if (modePref === 'event') return c.kind === 'event' ? 0 : (c.kind === 'focus' ? 1 : 2);
      if (modePref === 'task') return c.kind === 'task' ? 0 : (c.kind === 'focus' ? 1 : 2);
      if (modePref === 'focus') return c.kind === 'focus' ? 0 : (c.kind === 'event' ? 1 : 2);
      if (modePref === 'lowest') return c.kind === 'task' ? 0 : 1;
      return 0;
    };
    cands.sort((a, b) => {
      if (modePref) {
        const ma = modeScore(a), mb = modeScore(b);
        if (ma !== mb) return ma - mb;
        if (modePref === 'lowest') {
          const la = String(a.title || '').length, lb = String(b.title || '').length;
          if (la !== lb) return la - lb;
        }
      }
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.rank === 1) return (a.sub || 0) - (b.sub || 0) || a.seq - b.seq;
      if (a.rank === 4) return a.seq - b.seq;
      const aHas = Number.isFinite(a.timeMs);
      const bHas = Number.isFinite(b.timeMs);
      if (aHas && bHas) {
        const da = Math.abs(a.timeMs - nowMs);
        const db = Math.abs(b.timeMs - nowMs);
        if (da !== db) return da - db;
        return a.seq - b.seq;
      }
      if (aHas !== bHas) return aHas ? -1 : 1;
      return a.seq - b.seq;
    });
    return { today, now, item: cands[0] || null, total: cands.length };
  }

  function homeWeatherCardHtml() {
    const w = state.weather || {};
    const wa = D.buildWeatherAdvice(w);
    const isRemote = !!(w.source || w.sourceLabel);
    const offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    const cached = isRemote && (offline || !!w.lastSyncError);
    let info = '';
    if (w.temperature == null && !w.condition) info = '暂无天气数据';
    else if (cached) {
      const upd = String(w.updatedAt || w.fetchedAt || '').replace('T', ' ').slice(11, 16);
      info = '缓存数据（非实时）' + (upd ? ' · 更新于 ' + upd : '');
    } else {
      const p = w.precip != null && isFinite(Number(w.precip)) ? Number(w.precip) : null;
      const cond = String(w.condition || '');
      if ((p != null && p >= 40) || /雨|雪/.test(cond)) {
        info = p != null ? '降水概率 ' + p + '%' : cond;
      } else {
        const range = (w.tempMin != null && w.tempMax != null) ? (w.tempMin + '°~' + w.tempMax + '°') : '';
        const feels = w.apparentTemp != null ? ('体感 ' + w.apparentTemp + '°') : '';
        info = range && feels ? (range + ' · ' + feels) : (range || feels || (w.tempMin != null ? '' : '暂无更多实况'));
      }
    }
    const condText = w.condition || '天气';
    const aria = '今日天气 ' + (w.city || '未设置城市') + ' ' + (w.temperature != null ? w.temperature + '°' : '') + ' ' + condText + ' ' + info + '，点击查看详情';
    return `
      <section class="glass-card home-weather-card home-compact-row" data-open-modal="weather" aria-label="今日天气概览">
        <button type="button" class="home-weather-hit home-compact-hit" data-weather-open-date="today" aria-label="${esc(aria)}">
          <span class="home-compact-icon home-weather-glyph" aria-hidden="true">${/雨/.test(condText) ? '☂' : (/雪/.test(condText) ? '❄' : (/晴/.test(condText) ? '☀' : '⛅'))}</span>
          <span class="home-compact-main">
            <strong class="home-weather-city">${esc(w.city || '未设置城市')}</strong>
            <span class="home-weather-oneinfo">${esc(condText)} · ${esc(info)}</span>
          </span>
          <span class="home-weather-temp">${w.temperature != null ? esc(w.temperature) + '°' : '—'}</span>
          <span class="home-compact-arrow" aria-hidden="true">›</span>
        </button>
      </section>`;
  }
  function homeMoodCardHtml() {
    const mk = (state.moods && state.moods[D.todayKey()]) || '';
    const labels = { calm: '平静', energy: '元气', focus: '专注', sleepy: '犯困', low: '低落' };
    const dates = [];
    for (let i = 0; i < 7; i++) dates.push(D.addDaysKey(-i));
    const cnt = dates.filter(d => state.moods && state.moods[d]).length;
    const meta = (state.moodMeta && state.moodMeta[D.todayKey()]) || {};
    const tags = Array.isArray(meta.tags) && meta.tags.length ? ' · ' + meta.tags.slice(0, 3).join('、') : '';
    const sub = mk ? ('今天：' + (labels[mk] || mk) + tags) : '今天还没有记录心情';
    return `
      <section class="glass-card home-mood-card home-compact-row" data-open-modal="mood" aria-label="心情与健康概览">
        <button type="button" class="home-compact-hit" data-open-modal="mood" aria-label="打开心情与健康：${esc(sub)}">
          <span class="home-compact-icon" aria-hidden="true">◡</span>
          <span class="home-compact-main"><strong>心情与健康</strong><span>${esc(sub)}</span></span>
          <span class="home-compact-meta">近 7 天 ${cnt} 天</span>
          <span class="home-compact-arrow" aria-hidden="true">›</span>
        </button>
      </section>`;
  }
  function customHomeCardsHtml() {
    const occ = state.occupationId || 'office';
    const mods = (Array.isArray(state.customModules) ? state.customModules : []).filter(cm => cm && cm.insightsConfig && cm.insightsConfig.showOnHome === true && (!cm.occupationId || cm.occupationId === occ));
    if (!mods.length) return '';
    const today = D.todayKey();
    return '<div class="home-custom-strip" aria-label="首页显示的自定义模块">' + mods.slice(0, 4).map(cm => {
      const done = !!(cm.checkIns && cm.checkIns[today]);
      const rec = cm.records && cm.records[today];
      return `<button type="button" class="glass-card home-custom-mini" data-open-modal="custom:${esc(cm.id)}" aria-label="打开自定义模块 ${esc(cm.name)}">
        <span class="home-custom-mini-name">${esc(cm.name)}</span>
        <span class="home-custom-mini-state">${done ? '今日已打卡' : (rec ? '今日已记录' : '今日未记录')}</span>
      </button>`;
    }).join('') + '</div>';
  }

  function homeSmartCardHtml() {
    try { return (window.__wrSmartLinks && typeof window.__wrSmartLinks.homeCardHtml === 'function') ? window.__wrSmartLinks.homeCardHtml(state) : ''; } catch (_) { return ''; }
  }

  function renderToday() {
    const el = $('#view-today');
    if (!el) return;
    const now = new Date();
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    const wd = weekdays[now.getDay()];
    const model = buildTodayFocus(now);
    const item = model.item;
    const kindLabel = !item ? '' : (item.kind === 'focus' ? '专注' : item.kind === 'event' ? '日程' : '待办');

    const headHtml = `
      <header class="home-head">
        <div class="home-date-line">
          <span class="home-date" id="wr-home-date">${now.getMonth() + 1} 月 ${now.getDate()} 日</span>
          <span class="home-weekday">星期${wd}</span>
          <button type="button" class="home-quick-guide-btn" id="wr-quick-guide-btn" data-action="quick-guide" aria-label="快速了解：重播新手引导关键步骤">快速了解</button>
        </div>
        <button type="button" class="home-greeting-btn" data-action="edit-name" title="点击修改称呼">
          <span>${esc(D.buildOccupationGreeting(state))}</span>
          <svg style="width:13px;height:13px;opacity:.6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
      </header>`;

    const focusHtml = item ? `
      <section class="glass-card home-focus-card" id="wr-today-focus" data-today-focus="1" data-focus-kind="${esc(item.kind)}" data-focus-id="${esc(item.id)}" data-focus-rank="${item.rank}" data-home-focus-act="${esc(item.action)}" data-home-focus-id="${esc(item.id)}" role="button" tabindex="0" aria-labelledby="wr-today-focus-title">
        <div class="home-focus-head">
          <span class="home-focus-eyebrow">今天先做 · ${esc(kindLabel)}</span>
          <span class="soft-tag home-focus-badge">${esc(item.badge)}</span>
        </div>
        <h2 class="home-focus-title" id="wr-today-focus-title">${esc(item.title)}</h2>
        <div class="home-focus-meta" id="wr-today-focus-meta">${esc(item.meta)}</div>
        <div class="home-focus-foot">
          <span class="home-focus-source">${esc(item.source)}</span>
          <button type="button" class="glass-btn accent home-focus-btn" id="wr-today-focus-btn" data-home-focus-act="${esc(item.action)}" data-home-focus-id="${esc(item.id)}" data-focus-kind="${esc(item.kind)}">${esc(item.cta)}</button>
        </div>
      </section>` : `
      <section class="glass-card home-focus-card home-focus-empty" id="wr-today-focus" data-today-focus="1" data-home-empty="1" aria-labelledby="wr-today-focus-title">
        <div class="home-focus-head"><span class="home-focus-eyebrow">今天先做</span></div>
        <h2 class="home-focus-empty-title" id="wr-today-focus-title">今天还没有安排</h2>
      </section>`;

    const quickHtml = `
      <button type="button" class="home-quick-btn" id="wr-home-quick-btn" data-action="open-quick-capture" data-wr-qc-open="1" aria-haspopup="dialog" aria-controls="wr-qc-mask">
        <span class="home-quick-icon" aria-hidden="true">✍️</span>
        <span class="home-quick-text">
          <span class="home-quick-title">记一笔</span>
          <span class="home-quick-sub">一句话，小智帮你整理成待办、日程或备忘</span>
        </span>
        <span class="home-quick-arrow" aria-hidden="true">›</span>
      </button>`;

    // 后续事项：014 的续接入口挂载点（最多 1 行）+ 可配置的回顾入口（仅在确有今天的事项且今日复盘尚未归档时出现）
    let reviewRow = '';
    if (item && homeReviewEntryEnabled()) {
      const snap = reviewSnapshot();
      const archived = !!(snap && snap.evening && snap.evening.archived);
      if (!archived) {
        reviewRow = `
          <button type="button" class="home-follow-row" id="wr-home-review-entry" data-action="go-review">
            <span class="home-follow-icon" aria-hidden="true">🌙</span>
            <span class="home-follow-text">
              <span class="home-follow-title">今天还没复盘</span>
              <span class="home-follow-sub">去「回顾」用一分钟给今天收个尾</span>
            </span>
            <span class="home-follow-arrow" aria-hidden="true">›</span>
          </button>`;
      }
    }
    const followHtml = `
      <div class="home-followups" id="wr-home-followups" aria-label="接下来">
        <div id="wr-home-continue-slot" data-home-continue-slot data-home-continue-max="1"></div>
        ${reviewRow}
      </div>`;

    const weatherCardHtml = (state.enabledModules && state.enabledModules.weather === false) ? '' : homeWeatherCardHtml();
    const moodCardHtml = homeMoodCardHtml();
    const customHomeHtml = customHomeCardsHtml();
    const smartHomeHtml = homeSmartCardHtml();
    el.innerHTML = `<div class="home-slim" id="wr-home-slim">${headHtml}${focusHtml}${quickHtml}${weatherCardHtml}${moodCardHtml}${customHomeHtml}${smartHomeHtml}${followHtml}</div>`;
    // task-014：填充首页续接挂载点（最多 1 条，计入后续事项上限）
    try { if (typeof window.__wrFillHomeContinue === 'function') window.__wrFillHomeContinue(); } catch (_) {}
    // 手机端紧凑化：续接区最多显示一个真实可继续事项；没有就隐藏，不占位
    const pruneHomeFollow = () => {
      try {
        const box = el.querySelector('#wr-home-followups');
        if (!box) return;
        const slot = el.querySelector('#wr-home-continue-slot');
        const slotHas = !!(slot && slot.children.length);
        let shown = 0;
        Array.from(box.children).forEach(ch => {
          if (ch === slot) {
            ch.hidden = !slotHas;
            if (slotHas && shown < 1) shown++;
            return;
          }
          if (slotHas) { ch.hidden = true; return; }
          if (shown >= 1) { ch.hidden = true; return; }
          ch.hidden = false; shown++;
        });
        box.hidden = shown === 0;
      } catch (_) {}
    };
    pruneHomeFollow();
    setTimeout(pruneHomeFollow, 60);
    setTimeout(pruneHomeFollow, 400);
  }

  function openHomeFocusItem(action, id) {
    if (action === 'task') {
      openModal('tasks');
      if (id) {
        try {
          const row = document.querySelector(`#modal-body [data-toggle-task="${CSS.escape(id)}"]`);
          const wrap = row && row.closest('.check-row');
          if (wrap) {
            wrap.classList.add('wr-focus-target');
            wrap.scrollIntoView({ block: 'center' });
            setTimeout(() => wrap.classList.remove('wr-focus-target'), 2200);
          }
        } catch (_) {}
      }
      return;
    }
    if (action === 'schedule') {
      const b = window.__wrWorkbenchBridge;
      if (b && typeof b.openSchedule === 'function') { b.openSchedule(); return; }
      toast('日程正在加载，请稍候再试');
      return;
    }
    if (action === 'focus') {
      const b = window.__wrWorkbenchBridge;
      if (b && typeof b.openFocus === 'function') { b.openFocus(); return; }
      toast('专注空间正在加载，请稍候再试');
    }
  }

  /* ---------- 回顾页（task-009） ----------
     首屏自上而下：今日复盘 → 历史时间线 → 报告。数据来自 cloud-ext 的 __wrReviewBridge.snapshot()，
     记录本身仍保存在原有本地键（时间线、专注记录、报告缓存）里，不新增第二份数据源。 */
  function reviewSnapshot() {
    const b = window.__wrReviewBridge;
    if (b && typeof b.snapshot === 'function') {
      try { const s = b.snapshot(); if (s && typeof s === 'object') return s; } catch (_) {}
    }
    return {
      available: false, today: D.todayKey(),
      evening: { archived: false, done: 0, pending: 0, focusMin: 0, focusCount: 0 },
      focusToday: [],
      timeline: { count: 0, items: [] },
      report: { generated: false, generatedAt: '', autoGenerate: true },
    };
  }

  function renderReviewPage(force) {
    const el = $('#view-review');
    if (!el) return;
    const snap = reviewSnapshot();
    const sig = JSON.stringify(snap);
    if (!force && el.dataset.wrReviewSig === sig && el.querySelector('#wr-review-page')) return;
    el.dataset.wrReviewSig = sig;
    const today = snap.today || D.todayKey();
    const ev = snap.evening || {};
    const tl = snap.timeline || {};
    const rp = snap.report || {};
    const focusRecs = Array.isArray(snap.focusToday) ? snap.focusToday : [];
    const archived = !!ev.archived;
    const tlItems = Array.isArray(tl.items) ? tl.items.slice(0, 5) : [];

    const tlGroups = [];
    tlItems.forEach(it => {
      let grp = tlGroups.find(g => g.date === (it.date || '未标日期'));
      if (!grp) { grp = { date: it.date || '未标日期', items: [] }; tlGroups.push(grp); }
      grp.items.push(it);
    });
    const tlListHtml = tlItems.length ? `
      <ul class="review-tl-list" id="wr-review-timeline-list">
        ${tlGroups.map((grp, gi) => `
          <li class="review-tl-group">
            <details class="review-date-group"${gi === 0 ? ' open' : ''}>
              <summary class="review-date-summary"><span class="review-tl-date">${esc(grp.date)}</span><span class="review-date-count">${grp.items.length} 条记录</span><span class="review-date-toggle" aria-hidden="true">展开 / 收起</span></summary>
              <ul class="review-tl-sublist">
                ${grp.items.map(it => `
                  <li class="review-tl-item">
                    <button type="button" class="review-tl-btn" data-review-record-kind="timeline" data-review-record-id="${esc(it.id)}" data-review-locate="timeline:${esc(it.id)}" title="在时间线中定位这条记录">
                      <span class="review-tl-date">${esc(it.date)}</span>
                      <span class="review-tl-type">${esc(it.typeLabel || it.type || '记录')}</span>
                      <span class="review-tl-title">${esc(it.title)}</span>
                    </button>
                  </li>`).join('')}
              </ul>
            </details>
          </li>`).join('')}
      </ul>` : '<div class="review-empty" id="wr-review-timeline-empty">还没有历史记录</div>';

    const focusListHtml = focusRecs.length ? `
      <div class="review-focus-list" id="wr-review-focus-list">
        ${focusRecs.map(r => {
          const taskStatus = r.taskId ? (r.taskAccessible ? '' : (r.taskMissing ? ' · 原待办已删除' : (r.taskInaccessible ? ' · 来源待办不可访问' : ''))) : '';
          const sourceText = r.taskId ? (' · 来源待办：' + esc(r.taskTitle || '原待办') + taskStatus) : '';
          return `
          <div class="review-focus-row" data-review-focus-row="${esc(r.id)}">
            <button type="button" class="review-focus-item" data-review-focus-id="${esc(r.id)}" data-review-record-kind="focus" data-review-record-id="${esc(r.id)}" data-review-locate="focus:${esc(r.id)}" title="定位这条专注记录">
              <span class="review-focus-title">${esc(r.title || '未命名专注')}</span>
              <span class="review-focus-meta">${esc(r.date || today)}${r.timeLabel ? (' ' + esc(r.timeLabel)) : ''} · ${Number(r.minutes) || 0} 分钟 · ${r.completed ? '已完成' : '提前结束'}${sourceText}</span>
            </button>
            ${r.taskAccessible && r.taskId ? `<button type="button" class="mini-chip-btn review-focus-task-btn" data-review-open-task="${esc(r.taskId)}" title="返回来源待办">查看待办</button>` : ''}
          </div>`;
        }).join('')}
      </div>` : '<div class="review-empty" id="wr-review-focus-empty">还没有保存的专注记录（只有你在结果页主动保存后才会出现在这里）。</div>';

    el.innerHTML = `
      <div class="review-page" id="wr-review-page">
        <div class="page-title-block">
          <h1>回顾</h1>
          <p>把今天收个尾，也看看走过的时间线。只汇总这台设备上的真实记录。</p>
        </div>
        <div class="review-glance" id="wr-review-glance" aria-label="可扫读摘要">
          <span class="review-chip">今日待办 <b>${Number(ev.done) || 0}</b> 完成 · <b>${Number(ev.pending) || 0}</b> 待办</span>
          <span class="review-chip">专注 <b>${Number(ev.focusMin) || 0}</b> 分钟</span>
          <span class="review-chip">历史时间线 <b>${Number(tl.count) || 0}</b> 条</span>
          <span class="review-chip">周报 <b>${rp.generated ? '已生成' : '未生成'}</b></span>
        </div>

        <section class="glass-card review-card" id="wr-review-evening" data-review-section="evening" aria-labelledby="wr-review-evening-title">
          <div class="review-card-head">
            <div class="review-card-title-wrap">
              <span class="review-card-icon" aria-hidden="true">🌙</span>
              <div>
                <h2 class="review-card-title" id="wr-review-evening-title">今日复盘</h2>
                <div class="review-card-sub">${esc(today)} · ${archived ? '今日复盘已归档到时间线' : '今天还没有归档复盘'}</div>
              </div>
            </div>
            <span class="soft-tag review-state ${archived ? 'is-done' : 'is-pending'}" id="wr-review-evening-state">${archived ? '已归档' : '未归档'}</span>
          </div>
          <div class="review-evening-summary" id="wr-review-evening-summary">
            <span class="review-chip"><b>${Number(ev.done) || 0}</b> 项待办已完成</span>
            <span class="review-chip"><b>${Number(ev.pending) || 0}</b> 项待办未完成</span>
            <span class="review-chip">专注 <b>${Number(ev.focusMin) || 0}</b> 分钟 · ${Number(ev.focusCount) || 0} 次</span>
          </div>
          <div class="review-focus-block" id="wr-review-focus-block">
            <div class="review-sub-title">专注记录</div>
            ${focusListHtml}
          </div>
          <div class="review-card-actions">
            <button type="button" class="glass-btn accent review-action-btn" id="wr-review-evening-btn" data-review-open="evening" data-review-action="evening">${archived ? '查看今日复盘' : '开始复盘'}</button>
          </div>
        </section>

        <section class="glass-card review-card" id="wr-review-timeline" data-review-section="timeline" aria-labelledby="wr-review-timeline-title">
          <div class="review-card-head">
            <div class="review-card-title-wrap">
              <span class="review-card-icon" aria-hidden="true">🕰️</span>
              <div>
                <h2 class="review-card-title" id="wr-review-timeline-title">历史时间线</h2>
                <div class="review-card-sub">按日期保存的旧记录，可回看、搜索、导出</div>
              </div>
            </div>
            <span class="soft-tag" id="wr-review-timeline-count">${Number(tl.count) || 0} 条记录</span>
          </div>
          ${tlListHtml}
          <div class="review-card-actions">
            <button type="button" class="glass-btn review-action-btn" id="wr-review-timeline-btn" data-review-open="timeline" data-review-action="timeline">打开时间轴</button>
          </div>
        </section>

        <section class="glass-card review-card" id="wr-review-report" data-review-section="report" aria-labelledby="wr-review-report-title">
          <div class="review-card-head">
            <div class="review-card-title-wrap">
              <span class="review-card-icon" aria-hidden="true">📊</span>
              <div>
                <h2 class="review-card-title" id="wr-review-report-title">报告</h2>
                <div class="review-card-sub">周报 / 月报 / 年度回顾，只按真实记录统计，可导出长图</div>
              </div>
            </div>
            <span class="soft-tag" id="wr-review-report-state">${rp.generated ? '周报已生成' : '未生成'}</span>
          </div>
          <div class="review-report-body" id="wr-review-report-body">${rp.generated
            ? `本周周报已保存在本机${rp.generatedAt ? '（生成于 ' + esc(rp.generatedAt) + '）' : ''}，打开可查看完整统计并导出长图。`
            : '本周报告还没有生成。打开报告后会按当前记录实时统计并生成本周周报；可在报告里导出长图保存。'}</div>
          <div class="review-card-actions">
            <button type="button" class="glass-btn ${rp.generated ? '' : 'accent'} review-action-btn" id="wr-review-report-btn" data-review-open="report" data-review-action="report">${rp.generated ? '查看报告' : '生成周报'}</button>
          </div>
        </section>
      </div>`;
  }

  function openReviewSection(kind, trigger) {
    const b = window.__wrReviewBridge || window.__wrWorkbenchBridge || {};
    let fn = null;
    if (kind === 'evening') fn = b.openEvening || b.openEveningReview;
    if (kind === 'timeline') fn = b.openTimeline;
    if (kind === 'report') fn = b.openReport;
    if (typeof fn === 'function') {
      try { fn(trigger); return; } catch (_) {}
    }
    toast('该功能正在加载，请稍候再试');
  }

  function locateReviewEntry(kind, id, trigger) {
    const b = window.__wrReviewBridge;
    if (b && typeof b.locateRecord === 'function') {
      try { if (b.locateRecord(kind, id, trigger)) return; } catch (_) {}
    }
    if (kind === 'timeline') { openReviewSection('timeline', trigger); return; }
    const el = document.querySelector(`#view-review [data-review-focus-id="${id}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
  }

  /* task-014：快记/撤销等增量写入后，把本机最新待办/备忘合并进原站内存 state 并刷新视图 */
  window.__wrAppSetState = function (nextState) {
    try {
      if (!nextState || typeof nextState !== 'object') return false;
      state = nextState;
      applyTheme();
      renderAll();
      if (activeModal === 'tasks' || activeModal === 'memo') renderModalContent();
      return true;
    } catch (_) { return false; }
  };
  window.__wrAppReloadFromStorage = function () {
    try {
      const fresh = D.loadState();
      if (!fresh || typeof fresh !== 'object') return;
      if (Array.isArray(fresh.tasks)) state.tasks = fresh.tasks;
      if (Array.isArray(fresh.memos)) state.memos = fresh.memos;
      renderAll();
      if (activeModal === 'tasks' || activeModal === 'memo') renderModalContent();
    } catch (_) {}
  };

  /* task-013：待办模块生成结果 -> 既有待办写入路径（state.tasks + commit） */
  window.__wrTasksApi = {
    list: function () {
      return (Array.isArray(state.tasks) ? state.tasks : []).map(function (t) {
        return { id: t.id, title: t.title, done: !!t.done, dueAt: t.dueAt || null };
      });
    },
    addMany: function (items) {
      var added = [];
      var arr = Array.isArray(state.tasks) ? state.tasks : (state.tasks = []);
      var base = Date.now();
      (Array.isArray(items) ? items : []).forEach(function (it, i) {
        if (!it) return;
        var title = String(it.title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
        if (!title) return;
        var rec = {
          id: 't_gen_' + base + '_' + i + '_' + Math.random().toString(36).slice(2, 6),
          title: title,
          category: (it.category === 'life' || it.category === 'other') ? it.category : 'work',
          priority: (it.priority === 1 || it.priority === 3) ? it.priority : 2,
          done: false,
          dueAt: it.dueAt || null,
        };
        arr.unshift(rec);
        added.push(rec);
      });
      added.forEach(function (r) { markRecentTask(r.id); });
      if (added.length) commit();
      if (activeModal === 'tasks') renderModalContent();
      return added;
    },
    openTasks: function () { openModal('tasks'); },
    remove: function (ids) {
      try {
        var set = {};
        (Array.isArray(ids) ? ids : [ids]).forEach(function (id) { if (id != null) set[String(id)] = true; });
        var before = Array.isArray(state.tasks) ? state.tasks.length : 0;
        state.tasks = (Array.isArray(state.tasks) ? state.tasks : []).filter(function (t) { return !(t && set[String(t.id)]); });
        if (state.tasks.length === before) return 0;
        var removed = before - state.tasks.length;
        commit();
        if (activeModal === 'tasks') renderModalContent();
        return removed;
      } catch (_) { return 0; }
    },
    refresh: function () { try { if (activeModal === 'tasks') renderModalContent(); } catch (_) {} },
    setDone: function (id, done) {
      try {
        const t = (Array.isArray(state.tasks) ? state.tasks : []).find(x => x && String(x.id) === String(id));
        if (!t) return false;
        const next = !!done;
        if (!!t.done !== next) {
          t.done = next;
          commit();
          if (activeModal === 'tasks') renderModalContent();
        }
        return true;
      } catch (_) { return false; }
    },
    update: function (id, patch) {
      try {
        const t = (Array.isArray(state.tasks) ? state.tasks : []).find(x => x && String(x.id) === String(id));
        if (!t || !patch || typeof patch !== 'object') return false;
        ['title', 'category', 'priority', 'dueAt', 'done', 'doneAt'].forEach(function (k) {
          if (Object.prototype.hasOwnProperty.call(patch, k)) t[k] = patch[k];
        });
        commit();
        if (activeModal === 'tasks') renderModalContent();
        return true;
      } catch (_) { return false; }
    },
    openTask: function (id) {
      openModal('tasks');
      setTimeout(function () {
        try {
          const safe = (window.CSS && CSS.escape) ? CSS.escape(String(id)) : String(id);
          const btn = document.querySelector('#modal-body [data-toggle-task="' + safe + '"]');
          const row = btn && btn.closest('.check-row');
          if (row) {
            row.classList.add('wr-focus-target');
            row.scrollIntoView({ block: 'center' });
            if (btn.focus) btn.focus({ preventScroll: true });
            setTimeout(function () { row.classList.remove('wr-focus-target'); }, 2200);
          }
        } catch (_) {}
      }, 60);
    }
  };

  window.__wrSoundBridge = {
    get: function () { try { return !!state.soundEnabled; } catch (_) { return false; } },
    set: function (on) {
      try {
        state.soundEnabled = !!on;
        applyTheme();
        D.saveState(state);
        if (state.soundEnabled) playTone('pet');
        var onIco = $('#sound-icon-on'), offIco = $('#sound-icon-off');
        if (onIco) onIco.classList.toggle('hidden', !state.soundEnabled);
        if (offIco) offIco.classList.toggle('hidden', !!state.soundEnabled);
        return state.soundEnabled;
      } catch (_) { return false; }
    }
  };
  window.__wrRefreshPetMode = function () { try { if (typeof window.__wrPetPlusApply === 'function') window.__wrPetPlusApply(); } catch (_) {} try { renderPet(); } catch (_) {} };
  window.__wrPetSay = function (text, duration, opts) { try { petSay(text, duration, opts); } catch (_) {} };
  window.__wrPetCelebrate = function (text, key) { try { petCelebrate(text, key); } catch (_) {} };
  window.__wrPetClearBubble = function () { try { petClearBubble(); renderPet(); } catch (_) {} };
  window.__wrPetSetPosition = function (xRatio, yRatio) {
    try {
      state.pet = state.pet || { xRatio: 0.92, yRatio: 0.76, hidden: false, energy: 82, intimacy: 15 };
      state.pet.xRatio = Math.max(0.04, Math.min(0.96, Number(xRatio) || 0.92));
      state.pet.yRatio = Math.max(0.08, Math.min(0.88, Number(yRatio) || 0.76));
      try { D.saveState(state); } catch (_) {}
      renderPet();
    } catch (_) {}
  };
  window.__wrOpenModule = function (id) {
    try { closeCmd(); openModal(id); return true; } catch (_) { return false; }
  };
  window.__wrOpenOccupationSettings = function () {
    try { closeCmd(); openModal('occupation-onboarding'); return true; } catch (_) { return false; }
  };
  window.__wrThemeBridge = {
    get: function () { try { return state.theme || 'light'; } catch (_) { return 'light'; } },
    options: function () { try { return D.THEME_OPTIONS.map(function (t) { return { key: t.key, label: t.label, desc: t.desc }; }); } catch (_) { return []; } },
    set: function (key) {
      try {
        if (!D.THEME_OPTIONS.some(function (t) { return t.key === key; })) return false;
        state.theme = key;
        applyTheme();
        commit();
        return true;
      } catch (_) { return false; }
    }
  };
  window.__wrHomeEntryBridge = {
    get: function () {
      var greeting = true;
      try { greeting = localStorage.getItem('wisdom_home_greeting_v1') !== '0'; } catch (_) {}
      return { review: homeReviewEntryEnabled(), continue: homeContinueEnabled(), greeting: greeting };
    },
    setReview: function (on) {
      try {
        localStorage.setItem(HOME_REVIEW_ENTRY_KEY, on ? '1' : '0');
        renderAll();
        return homeReviewEntryEnabled() === !!on;
      } catch (_) { return false; }
    },
    setContinue: function (on) {
      try {
        localStorage.setItem(HOME_CONTINUE_ENABLED_KEY, on ? '1' : '0');
        if (typeof window.__wrAppRefresh === 'function') window.__wrAppRefresh('today');
        renderAll();
        return homeContinueEnabled() === !!on;
      } catch (_) { return false; }
    }
  };
  window.__wrAiChatBridge = {
    getMessages: function () { try { return JSON.parse(JSON.stringify(Array.isArray(state.aiMessages) ? state.aiMessages : [])); } catch (_) { return []; } },
    appendMessage: function (msg) {
      try {
        if (!Array.isArray(state.aiMessages)) state.aiMessages = [];
        state.aiMessages.push(msg);
        D.saveState(state);
        if (activeTab === 'ai') renderAiPage(); else renderAll();
        return true;
      } catch (_) { return false; }
    },
    updateMessage: function (id, patch) {
      try {
        var arr = Array.isArray(state.aiMessages) ? state.aiMessages : [];
        var m = arr.find(function (x) { return x && x.id === id; });
        if (!m) return false;
        Object.assign(m, patch || {});
        D.saveState(state);
        if (activeTab === 'ai') renderAiPage(); else renderAll();
        return true;
      } catch (_) { return false; }
    },
    switchTab: function (tab) { try { switchTab(tab); return true; } catch (_) { return false; } }
  };
  window.__wrModuleSettingsBridge = {
    get: function () {
      return {
        occupationId: state.occupationId || 'office',
        occupationChosen: !!state.occupationChosen,
        enabled: Object.assign({}, state.enabledModules || {}),
        order: (state.moduleOrder || []).slice(),
        registry: D.MODULE_REGISTRY.map(function (m) { return { id: m.id, name: m.name, group: m.group, icon: m.icon, color: m.color }; }),
        hiddenModules: (function () { try { var a = JSON.parse(localStorage.getItem('wisdom_hidden_modules_v1') || '[]'); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : []; } catch (_) { return []; } })(),
        customModules: (Array.isArray(state.customModules) ? state.customModules : []).map(function (cm) {
          var plan = cm.plan || {};
          return {
            id: cm.id, name: cm.name, goalInput: cm.goalInput || '', moduleType: cm.moduleType || '', category: cm.category || (plan && plan.category) || '',
            occupationId: cm.occupationId || '', createdAt: cm.createdAt || '',
            conclusion: (plan && (plan.conclusion || plan.cardConclusion)) || '',
            hasRecords: !!(cm.records && Object.keys(cm.records).length) || !!(cm.checkIns && Object.keys(cm.checkIns).length) || !!(Array.isArray(cm.entries) && cm.entries.length),
            recordsCount: Object.keys(cm.records || {}).length + (Array.isArray(cm.entries) ? cm.entries.length : 0),
            entriesCount: Array.isArray(cm.entries) ? cm.entries.length : 0,
            hasTool: !!(cm.tool && Number(cm.tool.version) === 2),
            toolKind: cm.tool && cm.tool.kind ? cm.tool.kind : '',
            checkInCount: Object.keys(cm.checkIns || {}).filter(function (k) { return cm.checkIns[k]; }).length,
            icon: cm.icon || 'star', color: cm.color || '#0E7490'
          };
        })
      };
    },
    setOccupation: function (id) {
      try {
        if (!D.OCCUPATION_PRESETS.some(function (o) { return o.id === id; })) return false;
        applyOccupation(id);
        commit();
        return true;
      } catch (_) { return false; }
    },
    setEnabled: function (id, on) {
      try {
        if (!D.MODULE_REGISTRY.some(function (m) { return m.id === id; })) return false;
        state.enabledModules = state.enabledModules || {};
        state.enabledModules[id] = !!on;
        D.saveState(state);
        renderAll();
        return true;
      } catch (_) { return false; }
    },
    createCustom: function (payload) {
      try {
        var data = payload || {};
        var CT = window.__wrCustomTools || null;
        var tool = null;
        if (data.tool) {
          if (!CT || typeof CT.validateTool !== 'function') return { ok: false, error: '模块配置校验不可用' };
          var tv = CT.validateTool(data.tool);
          if (!tv.ok) return { ok: false, error: (tv.errors && tv.errors[0]) || '模块配置无效' };
          tool = tv.tool;
        }
        var name = String(data.name || (tool && tool.name) || '').trim();
        if (!name) return { ok: false, error: '请先填写模块名称' };
        if (name.length > 24) return { ok: false, error: '模块名称不能超过 24 个字' };
        var existing = (Array.isArray(state.customModules) ? state.customModules : []);
        if (existing.some(function (c) { return c && String(c.name || '').trim().toLowerCase() === name.toLowerCase(); })) {
          return { ok: false, error: '已有同名模块「' + name + '」' };
        }
        if (D.MODULE_REGISTRY.some(function (m) { return String(m.name || '').trim().toLowerCase() === name.toLowerCase(); })) {
          return { ok: false, error: '已有同名内置模块「' + name + '」，无需重复创建' };
        }
        var category = String(data.category || 'auto');
        var extra = String(data.extra || '').trim();
        var tpl = D.findCustomModuleTemplate ? D.findCustomModuleTemplate(name) : null;
        var plan = D.buildCustomModulePlan({ name: name, category: category, extra: extra, userGoal: extra || name });
        var kindMeta = tool && CT.KIND_META && CT.KIND_META[tool.kind] ? CT.KIND_META[tool.kind] : null;
        var cm = {
          id: 'cm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          createdAt: new Date().toISOString(),
          name: name,
          icon: plan.icon || (tpl ? tpl.icon : (kindMeta && kindMeta.icon) || (data.icon || 'star')),
          color: plan.color || (tpl ? tpl.color : (kindMeta && kindMeta.color) || (data.color || '#0E7490')),
          category: plan.category,
          tplId: tpl ? tpl.id : null,
          moduleType: String(data.moduleType || (kindMeta && kindMeta.legacyType) || ''),
          goalInput: extra || '',
          plan: plan,
          checkIns: {},
          records: {},
          taskDone: {}
        };
        if (tool) {
          tool.name = name;
          cm.configVersion = 2;
          cm.tool = tool;
          cm.entries = [];
          if (!cm.goalInput) cm.goalInput = tool.rawInput || tool.purpose || '';
        }
        var prevList = state.customModules;
        state.customModules = existing.concat([cm]);
        try {
          D.saveState(state);
        } catch (saveErr) {
          state.customModules = prevList;
          return { ok: false, error: '保存失败，未创建模块' };
        }
        renderAll();
        return { ok: true, id: cm.id, name: cm.name, hasTool: !!tool };
      } catch (err) { return { ok: false, error: '创建失败，请重试' }; }
    },
    getCustomTool: function (id) {
      try {
        var cm = (Array.isArray(state.customModules) ? state.customModules : []).find(function (c) { return c && String(c.id) === String(id); });
        if (!cm) return { ok: false, error: '模块不存在' };
        var copy = function (o) { try { return JSON.parse(JSON.stringify(o)); } catch (_) { return null; } };
        return {
          ok: true, id: cm.id, name: cm.name || '', goalInput: cm.goalInput || '', moduleType: cm.moduleType || '',
          color: cm.color || '', category: cm.category || '', icon: cm.icon || '',
          tool: cm.tool && Number(cm.tool.version) === 2 ? copy(cm.tool) : null,
          entries: Array.isArray(cm.entries) ? copy(cm.entries) : [],
          legacyRecordsCount: Object.keys(cm.records || {}).length,
          legacyCheckIns: Object.keys(cm.checkIns || {}).filter(function (k) { return cm.checkIns[k]; }).length
        };
      } catch (_) { return { ok: false, error: '读取模块失败' }; }
    },
    applyCustomToolAdjust: function (id, proposedTool) {
      var CT = window.__wrCustomTools || null;
      if (!CT || typeof CT.sanitizeAdjustment !== 'function' || typeof CT.validateTool !== 'function') return { ok: false, error: '模块配置校验不可用' };
      var cm = (Array.isArray(state.customModules) ? state.customModules : []).find(function (c) { return c && String(c.id) === String(id); });
      if (!cm) return { ok: false, error: '模块不存在' };
      var entries = Array.isArray(cm.entries) ? cm.entries : [];
      var existingTool = cm.tool && Number(cm.tool.version) === 2 ? cm.tool : null;
      var res;
      if (existingTool) {
        res = CT.sanitizeAdjustment(existingTool, proposedTool, entries);
        if (!res.ok) return { ok: false, error: (res.errors && res.errors[0]) || '调整后的配置无效' };
      } else {
        var v = CT.validateTool(proposedTool);
        if (!v.ok) return { ok: false, error: (v.errors && v.errors[0]) || '调整后的配置无效' };
        res = { ok: true, tool: v.tool, changes: [{ kind: 'add', text: '启用自定义模块 2.0 配置（旧打卡 / 计划 / 记录保持原样，不自动补值）' }] };
      }
      var finalTool = res.tool;
      var name = String(finalTool.name || cm.name || '').trim();
      if (!name) return { ok: false, error: '请填写模块名称' };
      if (name.length > 24) return { ok: false, error: '模块名称不能超过 24 个字' };
      if ((Array.isArray(state.customModules) ? state.customModules : []).some(function (c) { return c && c !== cm && String(c.name || '').trim().toLowerCase() === name.toLowerCase(); })) {
        return { ok: false, error: '已有同名模块「' + name + '」' };
      }
      if (D.MODULE_REGISTRY.some(function (m) { return String(m.name || '').trim().toLowerCase() === name.toLowerCase() && String(m.name || '').trim().toLowerCase() !== String(cm.name || '').trim().toLowerCase(); })) {
        return { ok: false, error: '已有同名内置模块「' + name + '」，无需使用该名称' };
      }
      finalTool.name = name;
      var snap = { name: cm.name, tool: cm.tool, configVersion: cm.configVersion, entries: cm.entries };
      try {
        cm.name = name;
        cm.tool = finalTool;
        cm.configVersion = 2;
        cm.entries = entries;
        try {
          D.saveState(state);
        } catch (saveErr) {
          cm.name = snap.name; cm.tool = snap.tool; cm.configVersion = snap.configVersion; cm.entries = snap.entries;
          return { ok: false, error: '保存失败，未应用任何修改' };
        }
        renderAll();
        try { if (activeModal && (activeModal === 'custom:' + id || activeModal === 'tasks')) renderModalContent(); } catch (_) {}
        return { ok: true, id: cm.id, name: cm.name, tool: finalTool, changes: res.changes || [] };
      } catch (err) {
        cm.name = snap.name; cm.tool = snap.tool; cm.configVersion = snap.configVersion; cm.entries = snap.entries;
        return { ok: false, error: '应用修改失败，未写入任何变更' };
      }
    },
    moveBuiltin: function (id, dir) {
      try {
        var d = Number(dir) < 0 ? -1 : 1;
        var order = Array.isArray(state.moduleOrder) ? state.moduleOrder : [];
        var idx = order.indexOf(id);
        var target = idx + d;
        if (idx < 0 || target < 0 || target >= order.length) return false;
        var tmp = order[idx]; order[idx] = order[target]; order[target] = tmp;
        if (Array.isArray(state.cardOrder)) {
          var ci = state.cardOrder.indexOf(id);
          if (ci >= 0) {
            var j = ci + d;
            while (j >= 0 && j < state.cardOrder.length && String(state.cardOrder[j]).startsWith('preset:')) j += d;
            if (j >= 0 && j < state.cardOrder.length) {
              var ctmp = state.cardOrder[ci]; state.cardOrder[ci] = state.cardOrder[j]; state.cardOrder[j] = ctmp;
            }
          }
        }
        D.saveState(state);
        renderAll();
        return true;
      } catch (_) { return false; }
    },
    setCustomHidden: function (id, hidden) {
      try {
        var key = 'custom:' + String(id || '');
        var arr = [];
        try { arr = JSON.parse(localStorage.getItem('wisdom_hidden_modules_v1') || '[]'); } catch (_) { arr = []; }
        if (!Array.isArray(arr)) arr = [];
        arr = arr.filter(function (x) { return typeof x === 'string' && x !== key; });
        if (hidden) arr.push(key);
        try { localStorage.setItem('wisdom_hidden_modules_v1', JSON.stringify(arr)); } catch (_) {}
        renderAll();
        try { if (activeTab === 'modules' && typeof window.__wrWorkbenchSync === 'function') window.__wrWorkbenchSync(true); } catch (_) {}
        return true;
      } catch (_) { return false; }
    },
    moveCustom: function (id, dir) {
      try {
        var arr = Array.isArray(state.customModules) ? state.customModules : [];
        var idx = arr.findIndex(function (c) { return c && String(c.id) === String(id); });
        var next = idx + (Number(dir) < 0 ? -1 : 1);
        if (idx < 0 || next < 0 || next >= arr.length) return false;
        var tmp = arr[idx]; arr[idx] = arr[next]; arr[next] = tmp;
        D.saveState(state);
        renderAll();
        return true;
      } catch (_) { return false; }
    },
    deleteCustom: function (id) {
      try {
        var before = Array.isArray(state.customModules) ? state.customModules.length : 0;
        state.customModules = (Array.isArray(state.customModules) ? state.customModules : []).filter(function (c) { return c && String(c.id) !== String(id); });
        if (state.customModules.length === before) return { ok: false, error: '模块不存在' };
        try {
          var arr = JSON.parse(localStorage.getItem('wisdom_hidden_modules_v1') || '[]');
          if (Array.isArray(arr)) {
            var key = 'custom:' + String(id);
            localStorage.setItem('wisdom_hidden_modules_v1', JSON.stringify(arr.filter(function (x) { return x !== key; })));
          }
        } catch (_) {}
        D.saveState(state);
        renderAll();
        return { ok: true };
      } catch (_) { return { ok: false, error: '删除失败，请重试' }; }
    },
    renameCustom: function (id, name, goalInput) {
      try {
        var cm = (Array.isArray(state.customModules) ? state.customModules : []).find(function (c) { return c && String(c.id) === String(id); });
        if (!cm) return { ok: false, error: '模块不存在' };
        var next = String(name == null ? cm.name : name).trim();
        if (!next) return { ok: false, error: '模块名称不能为空' };
        if (next.length > 24) return { ok: false, error: '模块名称不能超过 24 个字' };
        if ((state.customModules || []).some(function (c) { return c && c !== cm && String(c.name || '').trim().toLowerCase() === next.toLowerCase(); })) {
          return { ok: false, error: '已有同名模块「' + next + '」' };
        }
        cm.name = next;
        if (goalInput != null) cm.goalInput = String(goalInput || '').trim();
        D.saveState(state);
        renderAll();
        return { ok: true, id: cm.id, name: cm.name };
      } catch (_) { return { ok: false, error: '保存失败，请重试' }; }
    }
  };
  window.__wrReloadModal = function () {
    try {
      renderAll();
      if (activeModal) renderModalContent();
      return true;
    } catch (_) { return false; }
  };
  window.__wrAppRefresh = function (which) {
    try {
      if (activeTab === 'today' && (!which || which === 'today' || which === 'all')) renderToday();
      else if (activeTab === 'review' && (!which || which === 'review' || which === 'all')) renderReviewPage(true);
    } catch (_) {}
  };
  window.__wrToggleHomeReviewEntry = function () {
    const next = !homeReviewEntryEnabled();
    try { localStorage.setItem(HOME_REVIEW_ENTRY_KEY, next ? '1' : '0'); } catch (_) {}
    renderAll();
    toast(next ? '首页会保留未完成复盘的短入口' : '已关闭首页回顾入口，仍可从底部「回顾」进入');
  };

  function renderTimelineSection(timeline) {
    if (!timeline.length) return '';
    return `
      <div class="glass-card timeline-card stagger-item" style="--i:6;">
        <div class="card-header">
          ${iconChipHtml('check', '#0E7490')}
          <div class="card-title-group">
            <div class="card-title">今日计划时间轴</div>
            <div class="card-subtitle">串联吃药 · 课表 · 待办 · 穿搭 · 建议入睡时间（可直接勾选完成）</div>
          </div>
          <span class="soft-tag">${timeline.filter(i => !i.done).length} 项待完成</span>
        </div>
        <div class="timeline-list">
          ${timeline.map((item, idx) => {
            const nodeCls = item.done ? 'done' : item.overdue ? 'overdue' : item.isNext ? 'now' : '';
            const isLast = idx === timeline.length - 1;
            return `
              <div class="timeline-row">
                <div class="timeline-time ${item.overdue ? 'overdue' : ''}">${esc(item.time)}</div>
                <div class="timeline-rail">
                  <div class="timeline-node ${nodeCls}"></div>
                  ${isLast ? '' : '<div class="timeline-line"></div>'}
                </div>
                <div class="timeline-content">
                  <div class="timeline-title ${item.done ? 'done' : ''}">
                    <span class="timeline-tag">${esc(item.kindLabel)}</span>
                    ${esc(item.title)}
                  </div>
                  <div class="timeline-sub ${item.overdue ? 'overdue' : ''}">${esc(item.subtitle)}</div>
                </div>
                <div class="timeline-action">
                  ${item.canToggle ? `
                    <button type="button" class="check-box ${item.done ? 'checked' : ''}" data-tl-toggle="${item.kind}" data-ref-id="${esc(item.refId)}" title="${item.done ? '取消完成' : '标记完成'}">
                      ${item.done ? '<svg style="width:12px;height:12px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
                    </button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderReorderControls(moduleId) {
    if (!reorderMode) return '';
    return `
      <div class="card-reorder-btns" onclick="event.stopPropagation()">
        <button type="button" class="order-btn" data-move-module="${moduleId}" data-dir="-1" title="上移">↑</button>
        <button type="button" class="order-btn" data-move-module="${moduleId}" data-dir="1" title="下移">↓</button>
      </div>
    `;
  }

  function renderWeatherSparkline(hourly) {
    if (!hourly || !hourly.length) return '';
    const temps = hourly.map(h => h.temp);
    const min = Math.min(...temps) - 1;
    const max = Math.max(...temps) + 1;
    const W = 220, H = 44;
    const pts = hourly.map((h, i) => {
      const x = (i / (hourly.length - 1)) * (W - 20) + 10;
      const y = H - 10 - ((h.temp - min) / Math.max(1, max - min)) * (H - 18);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `
      <svg width="100%" viewBox="0 0 ${W} ${H}" style="max-width:240px;display:block;margin-top:8px;">
        <polyline fill="none" stroke="url(#wGrad)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />
        <defs>
          <linearGradient id="wGrad" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stop-color="#5C93B8"/>
            <stop offset="100%" stop-color="#0E7490"/>
          </linearGradient>
        </defs>
        ${hourly.map((h, i) => {
          const x = (i / (hourly.length - 1)) * (W - 20) + 10;
          const y = H - 10 - ((h.temp - min) / Math.max(1, max - min)) * (H - 18);
          return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8" fill="#0E7490" />`;
        }).join('')}
      </svg>
    `;
  }

  function renderModuleCard(m, idx) {
    const today = D.todayKey();
    const delayStyle = `--i:${7 + idx};`;
    const reorderHtml = renderReorderControls(m.id);
    const links = D.computeSmartLinks(state);

    if (m.id === 'weather') {
      const w = state.weather || {};
      const wa = D.buildWeatherAdvice(w);
      const nextText = typeof window.__wrWeatherNextChangeText === 'function'
        ? window.__wrWeatherNextChangeText(w)
        : '同步天气后可判断下一次明显天气变化';
      const isRemote = !!(w.source || w.sourceLabel);
      const offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
      const cached = isRemote && (offline || !!w.lastSyncError);
      const minMax = (w.tempMin != null && w.tempMax != null)
        ? `${w.tempMin}°~${w.tempMax}°`
        : '高低温暂无数据';
      const sourceChip = cached
        ? '<span class="soft-tag">缓存天气·非实时</span>'
        : (isRemote ? '<span class="soft-tag">实时天气</span>' : '<span class="soft-tag">本地示例</span>');
      const aqiChip = w.aqi != null
        ? `<span class="soft-tag">AQI ${w.aqi} ${esc(w.aqiCategory || '')}</span>`
        : '<span class="soft-tag">AQI 暂无数据</span>';
      return `
        <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="weather">
          <div class="card-header">
            ${iconChipHtml(m.icon, m.color)}
            <div class="card-title-group">
              <div class="card-title">天气 · ${esc(w.city || '未设置城市')}</div>
              <div class="card-subtitle">${esc(wa.headline || '')}</div>
            </div>
            ${reorderHtml || aqiChip}
          </div>
          <div class="weather-body">
            <div>
              <div class="stat-row">
                <span class="stat-big">${w.temperature != null ? w.temperature + '°' : '—'}</span>
                <span class="stat-unit">${esc(w.condition || '暂无天气状况')} · ${minMax}</span>
              </div>
              <div class="weather-pills">
                <span class="soft-tag">${wa.umbrella ? '☔ 建议带伞' : '✓ 无需带伞'}</span>
                <span class="soft-tag">体感 ${w.apparentTemp != null ? w.apparentTemp + '°' : '暂无数据'}</span>
                <span class="soft-tag">降水 ${w.precip != null ? w.precip + '%' : '暂无数据'}</span>
                ${w.windDay != null ? `<span class="soft-tag">风 ${w.windDay} km/h</span>` : ''}
                ${w.uvIndex != null ? `<span class="soft-tag">UV ${w.uvIndex}</span>` : ''}
                ${w.humidity != null ? `<span class="soft-tag">湿度 ${w.humidity}%</span>` : ''}
              </div>
              <div class="wr-weather-next-change" data-home-weather-next>下一次明显天气变化：${esc(nextText)}</div>
              <div class="wr-weather-card-meta">${sourceChip}${cached ? `<span class="soft-tag">更新时间 ${esc(String(w.updatedAt || w.fetchedAt || '').replace('T', ' ').slice(0, 16) || '未记录')}</span>` : ''}</div>
              ${renderWeatherSparkline(w.hourly)}
              <div class="wr-weather-card-actions">
                <button type="button" class="mini-chip-btn primary" data-weather-open-date="today">查看今日逐小时天气</button>
                <button type="button" class="mini-chip-btn" data-weather-open-date="tomorrow">查看未来日期</button>
              </div>
            </div>
            <div class="weather-orb" style="color:${m.color};">
              ${ICONS.sun.replace('class="ico"', 'style="width:34px;height:34px"')}
            </div>
          </div>
        </article>
      `;
    }

    if (m.id === 'meals') {
      const rec = D.buildMealRecommendation(state.meals.prefs || {}, state);
      const log = state.meals.logs[today] || {};
      const flipped = flippedCards.has('meals');
      if (rec.mode === 'ingredients') {
        const top = rec.dishes[0];
        return `
          <div class="flip-wrap ${m.span} stagger-item" style="${delayStyle}">
            <article class="glass-card interactive module-card" data-open-modal="meals">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">吃饭 · ${esc(top ? top.name : '按食材推荐')}</div>
                  <div class="card-subtitle">按你的食材 · ${rec.dishes.length} 道菜可做</div>
                </div>
              </div>
              <div class="dish-list">
                ${rec.dishes.slice(0, 3).map(d => `
                  <div class="dish-item">
                    <span>${esc(d.name)}</span>
                    <span class="soft-tag">${d.ratio >= 1 ? '✅ 齐料' : '缺 ' + d.missing.join('、')}</span>
                  </div>
                `).join('')}
              </div>
            </article>
          </div>
        `;
      }
      const plan = rec.plan;
      const doneCount = [log.breakfast, log.lunch, log.dinner].filter(Boolean).length;
      return `
        <div class="flip-wrap ${m.span} stagger-item ${flipped ? 'flipped' : ''}" style="${delayStyle}">
          <div class="flip-inner">
            <article class="glass-card interactive module-card flip-face flip-front" data-open-modal="meals">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">吃饭 · ${esc(plan.name)}</div>
                  <div class="card-subtitle">${doneCount}/3 餐已打卡 · 约 ${plan.totalCalories} 千卡</div>
                </div>
                ${reorderHtml || `<div style="display:flex;gap:6px;align-items:center;" onclick="event.stopPropagation()">
                  <button type="button" class="mini-chip-btn" data-action="cycle-meal">换一套</button>
                  <button type="button" class="flip-corner-btn" data-flip-card="meals" title="翻面看营养细节">↻</button>
                </div>`}
              </div>
              ${links.mealTip ? `<div class="smart-tip">${esc(links.mealTip)}</div>` : ''}
              <div class="meal-pills" onclick="event.stopPropagation()">
                ${[
                  { key: 'breakfast', label: '早餐', dish: plan.breakfast.dish },
                  { key: 'lunch', label: '午餐', dish: plan.lunch.dish },
                  { key: 'dinner', label: '晚餐', dish: plan.dinner.dish },
                ].map(item => `
                  <button type="button" class="meal-pill ${log[item.key] ? 'checked' : ''}" data-toggle-meal="${item.key}">
                    <div class="meal-pill-top">
                      <span>${item.label}</span>
                      <span>${log[item.key] ? '✓' : '打卡'}</span>
                    </div>
                    <div class="meal-pill-dish">${esc(item.dish)}</div>
                  </button>
                `).join('')}
              </div>
            </article>
            <article class="glass-card module-card flip-face flip-back" onclick="event.stopPropagation()">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">${esc(plan.name)} · 热量拆解</div>
                  <div class="card-subtitle">${esc(plan.tag)}</div>
                </div>
                <button type="button" class="flip-corner-btn" data-flip-card="meals" title="翻回正面">↻</button>
              </div>
              <div class="detail-section" style="padding:10px 12px;font-size:12px;line-height:1.55;">
                <div><strong>早 (${plan.breakfast.kcal}kcal)：</strong>${esc(plan.breakfast.dish)}</div>
                <div><strong>午 (${plan.lunch.kcal}kcal)：</strong>${esc(plan.lunch.dish)}</div>
                <div><strong>晚 (${plan.dinner.kcal}kcal)：</strong>${esc(plan.dinner.dish)}</div>
              </div>
              <button type="button" class="mini-chip-btn" data-open-modal="meals" style="align-self:flex-start;">切换其他食谱方案 ›</button>
            </article>
          </div>
        </div>
      `;
    }

    if (m.id === 'fitness') {
      const plan = D.buildFitnessRecommendation(state.fitness.prefs || {}, state.gender, state).plan;
      const log = state.fitness.logs[today];
      const done = !!log?.done;
      const flipped = flippedCards.has('fitness');
      return `
        <div class="flip-wrap ${m.span} stagger-item ${flipped ? 'flipped' : ''}" style="${delayStyle}">
          <div class="flip-inner">
            <article class="glass-card interactive module-card flip-face flip-front" data-open-modal="fitness">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">健身</div>
                  <div class="card-subtitle">${done ? '今日已完成' : `${plan.minutes} 分钟 · ${plan.intensity}强度`}</div>
                </div>
                ${reorderHtml || `<button type="button" class="flip-corner-btn" data-flip-card="fitness" onclick="event.stopPropagation()" title="翻面看动作明细">↻</button>`}
              </div>
              ${links.fitnessTip ? `<div class="smart-tip">${esc(links.fitnessTip)}</div>` : ''}
              <div class="ring-flex">
                <div>
                  <div style="font-size:19px;font-weight:800;line-height:1.25;">${esc(plan.name)}</div>
                  <div class="stat-caption">${plan.exercises.length} 个动作 · 预计消耗 ${plan.calories} 千卡</div>
                </div>
                ${svgRingHtml(done ? 1 : 0, m.color, 64, 6.5, done ? '100%' : '0%', '完成')}
              </div>
              <div class="card-footer-row" onclick="event.stopPropagation()">
                <button type="button" class="glass-btn ${done ? 'done-pill' : 'accent'}" data-open-modal="fitness">${done ? '✓ 已练完 · 看记录' : '开始训练计时'}</button>
                <button type="button" class="mini-chip-btn" data-action="cycle-fitness">换方案</button>
              </div>
            </article>
            <article class="glass-card module-card flip-face flip-back" onclick="event.stopPropagation()">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">${esc(plan.name)} · 动作列表</div>
                  <div class="card-subtitle">先看清动作再开练</div>
                </div>
                <button type="button" class="flip-corner-btn" data-flip-card="fitness" title="翻回正面">↻</button>
              </div>
              <div style="font-size:12px;line-height:1.5;display:flex;flex-direction:column;gap:4px;">
                ${plan.exercises.map((ex, i) => `<div>${i + 1}. <strong>${esc(ex.name)}</strong> · ${esc(ex.prescription)}</div>`).join('')}
              </div>
              <button type="button" class="glass-btn accent" data-open-modal="fitness" style="align-self:flex-start;">进入计时器 ›</button>
            </article>
          </div>
        </div>
      `;
    }

    if (m.id === 'sleep') {
      const sp = D.buildSleepPlan(state.sleep, state);
      const ratio = sp.log ? sp.log.hours / sp.target : null;
      const pctStr = ratio === null ? null : `${Math.min(100, Math.round(ratio * 100))}%`;
      const flipped = flippedCards.has('sleep');
      return `
        <div class="flip-wrap ${m.span} stagger-item ${flipped ? 'flipped' : ''}" style="${delayStyle}">
          <div class="flip-inner">
            <article class="glass-card interactive module-card flip-face flip-front" data-open-modal="sleep">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">睡眠</div>
                  <div class="card-subtitle">今晚建议 ${sp.bedTime} 上床${sp.advancedMinutes ? `（提前 ${sp.advancedMinutes} 分钟）` : ''}</div>
                </div>
                ${reorderHtml || `<button type="button" class="flip-corner-btn" data-flip-card="sleep" onclick="event.stopPropagation()" title="翻面看睡前仪式">↻</button>`}
              </div>
              <div class="ring-flex">
                <div>
                  ${sp.log
                    ? `<div class="stat-row"><span class="stat-big">${sp.log.hours}</span><span class="stat-unit">小时</span></div>
                       <div class="stat-caption">${sp.blockStart} 起降刺激：${esc(sp.ritual.actions[0])}</div>`
                    : `<div style="font-size:16px;font-weight:700;">昨晚还没记录</div>
                       <div class="stat-caption">记一次才好算达标率与补休建议</div>`
                  }
                </div>
                ${svgRingHtml(ratio, m.color, 64, 6.5, pctStr, ratio === null ? '未记' : '达标')}
              </div>
              <div class="card-footer-row">
                <span style="font-size:12px;font-weight:650;color:var(--accent);">${sp.napNote ? esc(sp.napNote) : '调整昨晚时长与睡前仪式 ›'}</span>
              </div>
            </article>
            <article class="glass-card module-card flip-face flip-back" onclick="event.stopPropagation()">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">${esc(sp.ritual.label)}</div>
                  <div class="card-subtitle">${sp.blockStart} 开始执行</div>
                </div>
                <button type="button" class="flip-corner-btn" data-flip-card="sleep" title="翻回正面">↻</button>
              </div>
              <div style="font-size:12.5px;line-height:1.6;">
                ${sp.ritual.actions.map((a, i) => `<div>${i + 1}. ${esc(a)}</div>`).join('')}
              </div>
              <div style="display:flex;gap:8px;">
                <button type="button" class="mini-chip-btn" data-action="cycle-sleep-ritual">换仪式</button>
                <button type="button" class="mini-chip-btn primary" data-open-modal="sleep">记睡眠</button>
              </div>
            </article>
          </div>
        </div>
      `;
    }

    if (m.id === 'tasks') {
      const tb = D.buildTaskBrief(state.tasks);
      return `
        <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="tasks">
          <div class="card-header">
            ${iconChipHtml(m.icon, m.color)}
            <div class="card-title-group">
              <div class="card-title">事项</div>
              <div class="card-subtitle">${esc(tb.headline)}（支持拖给小智）</div>
            </div>
            ${reorderHtml || `<button type="button" class="mini-chip-btn" data-action="quick-add-task" onclick="event.stopPropagation()">+ 新增</button>`}
          </div>
          ${tb.pending.length === 0
            ? '<div class="stat-caption">今天待办都清空啦，去享受轻松时光吧。</div>'
            : `<div class="check-list" onclick="event.stopPropagation()">
                ${tb.mustDo.map(t => `
                  <div class="check-row" draggable="true" data-drag-text="${esc(t.title)}" data-toggle-task="${t.id}">
                    <button type="button" class="check-box ${t.done ? 'checked' : ''}"></button>
                    <span class="check-label ${t.done ? 'done' : ''}">${esc(t.title)}</span>
                    <span class="check-meta ${t.priority === 1 ? 'soon' : ''}">${t.priority === 1 ? '高优' : t.category === 'work' ? '工作' : '生活'}</span>
                  </div>
                `).join('')}
              </div>`
          }
        </article>
      `;
    }

    if (m.id === 'medicine') {
      const meds = state.medicines;
      const takenCount = meds.filter(x => x.takenDates?.[today]).length;
      const remaining = meds.length - takenCount;
      return `
        <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="medicine">
          <div class="card-header">
            ${iconChipHtml(m.icon, m.color)}
            <div class="card-title-group">
              <div class="card-title">吃药</div>
              <div class="card-subtitle">${meds.length ? `${takenCount}/${meds.length} 已吃` : '暂无常备药'}</div>
            </div>
            ${reorderHtml || `<span class="soft-tag">${remaining === 0 ? '今日全服完' : `还剩 ${remaining} 次`}</span>`}
          </div>
          ${meds.length === 0
            ? '<div class="stat-caption">今天无需服药 · 点此添加常备药或营养补剂</div>'
            : `<div class="check-list" onclick="event.stopPropagation()">
                ${meds.map(med => {
                  const taken = !!(med.takenDates && med.takenDates[today]);
                  return `
                    <div class="check-row" data-toggle-med="${med.id}">
                      <button type="button" class="check-box ${taken ? 'checked' : ''}">${taken ? '<svg style="width:12px;height:12px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>' : ''}</button>
                      <span class="check-label ${taken ? 'done' : ''}">${esc(med.name)} · ${esc(med.dose)}</span>
                      <span class="check-meta">${esc(med.time)}</span>
                    </div>
                  `;
                }).join('')}
              </div>`
          }
        </article>
      `;
    }

    if (m.id === 'wardrobe') {
      const wp = D.buildWardrobePlan(state);
      const flipped = flippedCards.has('wardrobe');
      return `
        <div class="flip-wrap ${m.span} stagger-item ${flipped ? 'flipped' : ''}" style="${delayStyle}">
          <div class="flip-inner">
            <article class="glass-card interactive module-card flip-face flip-front" data-open-modal="wardrobe">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">衣品穿搭</div>
                  <div class="card-subtitle">体感 ${wp.feelsLike}°C${wp.rainy ? ' · 有雨' : ''}</div>
                </div>
                ${reorderHtml || `<div style="display:flex;gap:6px;align-items:center;" onclick="event.stopPropagation()">
                  <button type="button" class="mini-chip-btn" data-action="cycle-outfit">换一套</button>
                  <button type="button" class="flip-corner-btn" data-flip-card="wardrobe" title="翻面看降温预警">↻</button>
                </div>`}
              </div>
              ${links.wardrobeTip ? `<div class="smart-tip">${esc(links.wardrobeTip)}</div>` : ''}
              <div class="outfit-row">
                ${wp.pieces.length === 0
                  ? '<div class="stat-caption">22℃左右：薄长袖 + 外套即可 · 点此录入衣橱单品</div>'
                  : wp.pieces.map(p => `
                      <div class="outfit-piece">
                        <span class="outfit-swatch" style="background:${esc(p.colorHex || '#ddd')};"></span>
                        <div>
                          <div class="outfit-name">${esc(p.name)}</div>
                          <div class="outfit-meta">${esc(p.color)} · 保暖度 ${p.warmth}/5</div>
                        </div>
                      </div>
                    `).join('')
                }
              </div>
              <div class="stat-caption" style="margin-top:0;">${esc(wp.reason)}</div>
            </article>
            <article class="glass-card module-card flip-face flip-back" onclick="event.stopPropagation()">
              <div class="card-header">
                ${iconChipHtml(m.icon, m.color)}
                <div class="card-title-group">
                  <div class="card-title">明日预判与衣橱提醒</div>
                  <div class="card-subtitle">提前一晚帮你备好明早衣服</div>
                </div>
                <button type="button" class="flip-corner-btn" data-flip-card="wardrobe" title="翻回正面">↻</button>
              </div>
              <div class="detail-section" style="padding:10px 12px;font-size:12.5px;line-height:1.5;">
                ${links.wardrobeTip ? `<div style="color:var(--warning);font-weight:650;margin-bottom:4px;">${esc(links.wardrobeTip)}</div>` : ''}
                <div>明早建议：${esc(state.weather.forecast?.[1]?.text || '多云')}（${state.weather.forecast?.[1]?.min ?? 14}°~${state.weather.forecast?.[1]?.max ?? 24}°C），按同款或加薄外搭准备即可。</div>
              </div>
              <button type="button" class="mini-chip-btn primary" data-open-modal="wardrobe" style="align-self:flex-start;">管理我的衣橱 (${state.wardrobe.items.length}) ›</button>
            </article>
          </div>
        </div>
      `;
    }

    if (m.id === 'work') {
      const wp = D.buildWorkPlan(state.work);
      const noWorkData = !(state.work.slots && state.work.slots.length) && wp.todaySlots.length === 0;
      const occId = state.occupationId || 'office';
      if (noWorkData) {
        const emptyTitle = occId === 'student' ? '今天暂无课表 · 点此导入课表' : '今天暂无课表 · 点此粘贴课表';
        const emptyTip = occId === 'teacher'
          ? '日常上课准备：提前备好教案与课件，课前 10 分钟到教室检查设备；课间喝温水护嗓、做踝泵伸展缓解久站。'
          : occId === 'student'
            ? '今日自习建议：先复习今天课程 20 分钟，再完成 1 个 25 分钟专注块；记得整理作业/考试截止日期。'
            : '在下方「粘贴课表文本一键导入」粘贴教务系统课表，导入后自动生成周网格与每日提醒。';
        return `
          <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="work">
            <div class="card-header">
              ${iconChipHtml(m.icon, m.color)}
              <div class="card-title-group">
                <div class="card-title">课表</div>
                <div class="card-subtitle">${occId === 'teacher' ? '上课提醒 · 课表未导入' : occId === 'student' ? '课表 · 尚未导入' : '课表 · 尚未导入'}</div>
              </div>
              ${reorderHtml}
            </div>
            <div style="font-size:14.5px;font-weight:700;line-height:1.45;">${esc(emptyTitle)}</div>
            <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.6;margin-top:5px;">${esc(emptyTip)}</div>
          </article>
        `;
      }
      return `
        <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="work">
          <div class="card-header">
            ${iconChipHtml(m.icon, m.color)}
            <div class="card-title-group">
              <div class="card-title">课表</div>
              <div class="card-subtitle">第 ${wp.weekNumber} 周 · ${wp.todaySlots.length ? `今日 ${wp.todaySlots.length} 节` : '今日无课'}</div>
            </div>
            ${reorderHtml}
          </div>
          <div style="font-size:14.5px;font-weight:700;line-height:1.45;">${esc(wp.headline)}</div>
          ${wp.todaySlots.length ? `
            <div class="weather-pills">
              ${wp.todaySlots.map(s => `<span class="soft-tag">${esc(s.startStr)} ${esc(s.name)}</span>`).join('')}
            </div>
          ` : ''}
        </article>
      `;
    }

    if (m.id === 'period') {
      const pp = D.buildPeriodPlan(state.period);
      return `
        <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="period">
          <div class="card-header">
            ${iconChipHtml(m.icon, m.color)}
            <div class="card-title-group">
              <div class="card-title">生理期</div>
              <div class="card-subtitle">${pp.hasData ? `${pp.phaseLabel} · 周期第 ${pp.cycleDay} 天` : '未记录周期'}</div>
            </div>
            ${reorderHtml}
          </div>
          <div class="stat-row">
            <span class="stat-big">${pp.hasData ? pp.cycleDay : '--'}</span>
            ${pp.hasData ? '<span class="stat-unit">天</span>' : ''}
          </div>
          <div class="stat-caption">${esc(pp.headline)}</div>
        </article>
      `;
    }

    if (m.id === 'memo') {
      const latest = [...state.memos].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))[0];
      const detected = latest ? D.detectMemoTime(latest.content) : null;
      return `
        <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="memo">
          <div class="card-header">
            ${iconChipHtml(m.icon, m.color)}
            <div class="card-title-group">
              <div class="card-title">备忘录</div>
              <div class="card-subtitle">共 ${state.memos.length} 条${latest?.pinned ? ' · 已置顶' : ''}</div>
            </div>
            ${reorderHtml}
          </div>
          ${latest
            ? `<div>
                <div style="font-size:15px;font-weight:700;margin-bottom:4px;">${esc(latest.title || '(无标题)')}</div>
                <div class="stat-caption" style="margin-top:0;">${esc(latest.content)}</div>
              </div>
              ${detected ? `<div class="card-footer-row" onclick="event.stopPropagation()">
                <button type="button" class="mini-chip-btn primary" data-memo-to-task="${latest.id}">识别到「${esc(detected.label)}」→ 建为事项</button>
              </div>` : ''}`
            : '<div class="stat-caption">随手记下想法，含时间词会自动提示转为待办。</div>'
          }
        </article>
      `;
    }

    if (m.id === 'sports') {
      const rec = D.buildSportRecommendation(state.sports.prefs || {}, state.weather, state.gender, state);
      const sLog = state.sports.logs[today];
      return `
        <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="sports">
          <div class="card-header">
            ${iconChipHtml(m.icon, m.color)}
            <div class="card-title-group">
              <div class="card-title">运动 · ${esc(sLog ? (sLog.activity || '已运动') : rec.pick.name)}</div>
              <div class="card-subtitle">${sLog ? '今日已运动' : `建议 ${rec.pick.min} 分钟`}</div>
            </div>
            ${reorderHtml}
          </div>
          <div style="font-size:13px;color:var(--text-secondary);line-height:1.5;">${sLog ? `今天：${esc(sLog.activity)}${sLog.minutes ? ' · ' + sLog.minutes + ' 分钟' : ''}` : esc(rec.pick.tips)}</div>
        </article>
      `;
    }

    // entertainment
    const entLog = state.entertainment.logs[today];
    const pick = D.LEISURE_PICKS[new Date().getDate() % D.LEISURE_PICKS.length];
    return `
      <article class="glass-card interactive module-card ${m.span} stagger-item" style="${delayStyle}" data-open-modal="entertainment">
        <div class="card-header">
          ${iconChipHtml(m.icon, m.color)}
          <div class="card-title-group">
            <div class="card-title">娱乐 · 放松建议</div>
            <div class="card-subtitle">${entLog ? '今日已记录' : '给自己留一段不内耗的休息'}</div>
          </div>
          ${reorderHtml}
        </div>
        <div style="font-size:16px;font-weight:750;">${entLog ? `今天：${esc(entLog.activity)}` : `${esc(pick.name)}（${pick.minutes} 分钟）`}</div>
        <div class="stat-caption" style="margin-top:0;">${entLog ? esc(entLog.note || '放松得不错') : esc(pick.mood)}</div>
      </article>
    `;
  }

  /* ---------- 自定义模块：确保存在结构化方案（旧模块自动补齐，不出现空壳） ---------- */
  function ensureCustomPlan(cm) {
    if (!cm.plan || !Array.isArray(cm.plan.dailyTips) || !cm.plan.dailyTips.length) {
      const oldIcon = cm.icon, oldColor = cm.color;
      cm.plan = D.buildCustomModulePlan({ name: cm.name, category: cm.category || 'auto', extra: cm.goalInput || '' });
      if (oldIcon) cm.plan.icon = oldIcon;
      if (oldColor) cm.plan.color = oldColor;
    }
    if (!Array.isArray(cm.plan.tasks) || !Array.isArray(cm.plan.reasons) || !cm.plan.metrics || !Array.isArray(cm.plan.library) || cm.plan.planVersion !== 2) {
      const oldIcon = cm.plan.icon, oldColor = cm.plan.color;
      cm.plan = D.finalizeCustomPlan(cm.plan, { name: cm.name, userGoal: cm.plan.userGoal || cm.goalInput || cm.name, text: cm.name });
      if (oldIcon) cm.plan.icon = oldIcon;
      if (oldColor) cm.plan.color = oldColor;
    }
    if (!cm.records) cm.records = {};
    if (!cm.checkIns) cm.checkIns = {};
    if (!cm.taskDone) cm.taskDone = {};
    return cm.plan;
  }

  /* ==========================================================================
     DemandPlanEngine 前端接入：三层生成（API→本地兜底→缓存读取）+ 统一输入卡/反馈/打卡
     ========================================================================== */
  function engineAiReady() {
    const cfg = state.aiConfig || {};
    return !!(cfg.mode === 'cloud' && String(cfg.apiKey || '').trim());
  }
  function engineKey(module, opts) { return (opts && opts.key) || ('engine:' + module); }
  function engineCtxNow() { return D.DemandPlanEngine.ContextResolver(state); }

  const ENGINE_QUICK = {
    fitness: ['瘦肚子 15分钟 无器械 新手', '久坐肩颈放松 10分钟', '今天太累 舒缓拉伸 12分钟', '增肌 20分钟 无器械'],
    meals: ['减脂 10分钟 鸡蛋西红柿 乳糖不耐', '增肌 20分钟 鸡胸肉 西兰花', '暖胃 15分钟 鸡蛋 面条', '维持均衡 20分钟'],
    sleep: ['昨晚只睡了5小时 很困', '下午喝了咖啡 睡不着', '加班脑子停不下来', '规律作息 今晚早睡'],
    period: ['经期第1~2天 痛经明显', '经期第2天 轻微不适', '周期第14天 状态好', '黄体期 易烦躁'],
    lesson: ['幼儿园 让孩子们了解数字简单加法', '小学二年级 数学 认识钟表', '初二数学 勾股定理 40分钟', '大学 管理学 案例分析'],
    custom: ['改成亲子游戏', '今天太累', '只要15分钟', '没器械', '换一个'],
  };
  const ENGINE_FEEDBACK_CHIPS = {
    fitness: ['今天太累', '太难', '太简单', '没时间', '只要室内', '没器械', '换一套'],
    meals: ['只要15分钟', '乳糖不耐', '清淡一点', '换一套'],
    sleep: ['太困', '喝了咖啡', '加班脑子停不下来', '睡不着', '换一套'],
    period: ['痛经7分', '太累', '换一套'],
    lesson: ['太累', '只要15分钟', '改成亲子游戏', '换一套'],
    custom: ['今天太累', '太难', '太简单', '没时间', '只要室内', '没器械', '乳糖不耐', '改成亲子游戏', '换一个'],
  };
  const ENGINE_PLACEHOLDER = {
    fitness: '如：瘦肚子 15分钟 无器械 新手 / 今天太累 舒缓拉伸 12分钟',
    meals: '如：减脂 10分钟 鸡蛋西红柿 乳糖不耐 / 暖胃 15分钟 面条 鸡蛋',
    sleep: '如：昨晚只睡了5小时 很困 / 下午喝了咖啡 加班脑子停不下来',
    period: '如：经期第2天 痛经7分 / 周期第14天 状态好',
    lesson: '如：幼儿园 让孩子们了解数字简单加法 / 初二数学 勾股定理 讲练结合',
    custom: '一句话说需求，如：给仓鼠布置笼子 / 准备产品经理面试 / 减脂餐 乳糖不耐',
  };

  function engineActivePlan(entry) {
    if (!entry || !entry.plan) return null;
    const plan = entry.plan;
    const alts = Array.isArray(plan.alternatives) ? plan.alternatives : [];
    const idx = Number(entry.altIndex) || 0;
    if (!idx || idx < 1 || idx > alts.length) return plan;
    const alt = alts[idx - 1];
    if (!alt) return plan;
    const altTasks = Array.isArray(alt.tips) ? alt.tips.filter(t => t && t.title) : [];
    const base = Object.assign({}, plan, {
      altTitle: alt.title,
      altDesc: alt.desc || '',
      reasons: [`已切换同受众备选版本「${alt.title}」${alt.desc ? '：' + alt.desc : ''}`].concat((plan.reasons || []).slice(0, 3)),
    });
    if (altTasks.length) {
      const mapped = altTasks.map(t => ({ title: t.title, desc: t.keyPoint || '', amountOrDuration: t.durationOrAmount || '10 分钟', tips: t.keyPoint || '', alternatives: [], done: false }));
      // 备选版本不足 3 步时补充主方案里的基础步骤，避免只显示 1 步
      if (mapped.length < 3) {
        (plan.tasks || []).forEach(pt => {
          if (mapped.length < 3 && !mapped.some(x => x.title === pt.title)) mapped.push(Object.assign({}, pt));
        });
      }
      base.tasks = mapped;
      base.conclusion = `${alt.title}：${alt.desc || plan.conclusion}`;
      base.cardConclusion = base.conclusion;
    }
    return base;
  }

  function engineContextStamp(module, ctx) {
    const c = ctx || engineCtxNow();
    if (module === 'fitness') return ['f', c.sleepLow ? 1 : 0, c.sleepHours, c.periodEarly ? 1 : 0, c.periodSevere ? 1 : 0, c.cycleDay, c.pain >= 6 ? 1 : 0, c.highIntensityYesterday ? 1 : 0, c.workoutDone ? 1 : 0].join('|');
    if (module === 'meals') return ['m', c.lactose ? 1 : 0, (c.allergies || []).join(','), c.periodEarly ? 1 : 0, c.periodSevere ? 1 : 0, c.todayHighIntensity ? 1 : 0].join('|');
    if (module === 'sleep') return ['s', c.sleepHours, c.sleepLow ? 1 : 0, c.periodSevere ? 1 : 0, c.caffeine || 0].join('|');
    if (module === 'period') return ['p', c.cycleDay, c.pain, c.periodSevere ? 1 : 0].join('|');
    return '';
  }
  function engineContextNote(module, ctx) {
    const c = ctx || engineCtxNow();
    const parts = [];
    if (module === 'fitness') {
      if (c.periodEarly || c.periodSevere) parts.push(`生理期第 ${c.cycleDay || 1} 天${c.pain >= 6 ? ' · 痛经 ' + c.pain + '/10' : ''} → 垫上舒缓 RPE≤4 无跳跃`);
      else if (c.sleepLow) parts.push(`昨晚仅睡 ${c.sleepHours}h → 自动降为舒缓/拉伸`);
      else if (c.highIntensityYesterday) parts.push('昨天高强度训练 → 今天恢复为主');
      else parts.push('已按今日身体状态与昨日记录刷新强度与动作');
    } else if (module === 'meals') {
      if (c.lactose) parts.push('乳糖不耐 → 已排除乳制品并给平替');
      if (c.periodSevere || c.periodEarly) parts.push('经期 → 优先温热补铁');
      if (c.todayHighIntensity) parts.push('今日高强度训练 → 晚餐蛋白质略增');
      if (!parts.length) parts.push('已按今日状态刷新食谱');
    } else if (module === 'sleep') {
      if (c.sleepLow) parts.push(`昨晚仅睡 ${c.sleepHours}h → 午休 20 分钟 + 今晚提前上床`);
      else parts.push('已按最新记录刷新今晚入睡建议');
    } else if (module === 'period') {
      parts.push(c.periodSevere ? '经期第 1~2 天/痛经≥6 → 垫上舒缓 + 温热补铁' : `周期第 ${c.cycleDay || '?'} 天 → 按阶段护理`);
    } else parts.push('已按今日状态刷新');
    return parts.join('；');
  }

  function engineEnsureEntry(module, opts) {
    const o = opts || {};
    const key = engineKey(module, o);
    const E = D.DemandPlanEngine;
    let entry = E.PlanCache.get(key);
    if (entry && entry.plan) {
      const ctxNow = E.ContextResolver(state);
      try { entry = E.DailyMixAdjust(entry, module, ctxNow, state); } catch (_) {}
      // 上下文发生变化（睡眠/经期/过敏/天气/训练）→ 本地刷新方案；不调用 API
      const stamp = engineContextStamp(module, ctxNow);
      if (stamp && (!entry.contextStamp || entry.contextStamp !== stamp) && ['fitness', 'meals', 'sleep', 'period'].includes(module)) {
        try {
          const parsed = Object.assign({}, entry.parsed || {});
          if (parsed.lessonInputs) parsed.lessonInputs = Object.assign({}, parsed.lessonInputs);
          // 清除上次的临时舒缓标记，让上下文重新决定（若用户之前主动点太累且仍 tired 保留）
          if (module === 'fitness' && parsed.gentle && parsed.feel !== 'tired' && !parsed.jointCare) parsed.gentle = false;
          const res = E.generateLocal(module, entry.demandText || '', { ctx: ctxNow, parsed, localOpts: entry.opts || {} }, state);
          if (res && res.plan) {
            res.plan.reasons = [`已结合最新状态刷新：${engineContextNote(module, ctxNow)}`].concat((res.plan.reasons || []).filter(Boolean)).slice(0, 4);
            entry.plan = res.plan; entry.parsed = res.parsed; entry.source = 'local-context'; entry.day = D.todayKey(); entry.altIndex = 0;
          }
        } catch (_) {}
        entry.contextStamp = stamp;
        E.PlanCache.set(key, entry);
      } else if (stamp && !entry.contextStamp) {
        entry.contextStamp = stamp;
        E.PlanCache.set(key, entry);
      }
      return entry;
    }
    const demand = o.defaultDemand != null ? String(o.defaultDemand || '') : '';
    const ctxNew = E.ContextResolver(state);
    const res = E.generateLocal(module, demand, { ctx: ctxNew, localOpts: o.localOpts || {} }, state);
    if (!res) return null;
    entry = { key, module, demandText: demand, parsed: res.parsed, plan: res.plan, source: 'local', day: D.todayKey(), taskDone: {}, records: {}, feedback: [], altIndex: 0, opts: o.localOpts || {}, contextStamp: engineContextStamp(module, ctxNew) };
    E.PlanCache.set(key, entry);
    return entry;
  }

  function engineDemandCardHtml(module, entry, opts) {
    const o = opts || {};
    const val = (entry && entry.demandText) || '';
    const quick = o.isCustom ? ['给仓鼠布置笼子', '准备产品经理面试', '喂猫', '减脂餐 乳糖不耐'] : (ENGINE_QUICK[module] || []);
    return `
      <div class="detail-section demand-card">
        <h4>💬 一句话说需求（缺失信息会自动推断并标注默认）</h4>
        <div class="demand-input-row">
          <input class="glass-input" id="engine-input-${module}" value="${esc(val)}" placeholder="${esc(o.placeholder || ENGINE_PLACEHOLDER[module] || '')}" />
          <button type="button" class="glass-btn accent" data-action="engine-generate" data-module="${module}" ${o.cmid ? `data-cmid="${o.cmid}"` : ''}>✨ 生成 / 更新方案</button>
        </div>
        <div class="pill-row demand-quick">
          ${quick.map(q => `<button type="button" class="mini-chip-btn" data-engine-quick="${esc(q)}" data-module="${module}">${esc(q)}</button>`).join('')}
        </div>
        <div class="engine-ai-note">${engineAiReady()
          ? '已配置 DeepSeek：仅在点「生成 / 换一套 / 微调」时调用一次（8 秒超时，严格 JSON 校验后写入本地缓存）；日常打开、勾选、看图表只读本地缓存。'
          : '未配置 API Key：全部使用本地规则 + 跨模块上下文生成；可在设置页可选填写 DeepSeek Key，默认关闭，仅存本机。'}</div>
      </div>
    `;
  }

  function engineTaskRowsHtml(module, plan, entry, opts) {
    const today = D.todayKey();
    const doneMap = (entry.taskDone && entry.taskDone[today]) || {};
    return (plan.tasks || []).map((t, i) => {
      const checked = !!(doneMap[i]);
      const interactive = !plan.altView || (plan.tasks && plan.tasks.length >= 3 && opts.allowToggle !== false);
      return `<div class="custom-task-row engine-task-row ${checked ? 'done' : ''}">
        ${opts.allowToggle === false ? '' : `<button type="button" class="check-box ${checked ? 'checked' : ''}" data-action="engine-task-toggle" data-module="${module}" data-index="${i}" ${opts.cmid ? `data-cmid="${opts.cmid}"` : ''} title="${checked ? '取消完成' : '标记完成'}">${checked ? '✓' : ''}</button>`}
        <div style="flex:1;min-width:0;">
          <div class="custom-tip-top"><span>${esc(t.title || '')}</span><span class="soft-tag">${esc(t.amountOrDuration || '')}</span></div>
          <div class="custom-tip-key">${esc(t.desc || t.tips || '')}</div>
          ${t.tips && t.desc && t.tips !== t.desc ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">要点：${esc(t.tips)}</div>` : ''}
          ${Array.isArray(t.alternatives) && t.alternatives.length ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">替代：${t.alternatives.map(esc).join('；')}</div>` : ''}
        </div>
      </div>`;
    }).join('');
  }

  function engineFeedbackHtml(module, opts) {
    const o = opts || {};
    const chips = ENGINE_FEEDBACK_CHIPS[module] || ENGINE_FEEDBACK_CHIPS.custom;
    return `<div class="engine-feedback">
      <div class="field-label" style="margin-bottom:6px;">一句话微调（立即重算，不用重填表）</div>
      <div class="pill-row engine-feedback-chips">
        ${chips.map(c => `<button type="button" class="mini-chip-btn" data-engine-feedback="${esc(c)}" data-module="${module}" ${o.cmid ? `data-cmid="${o.cmid}"` : ''}>${esc(c)}</button>`).join('')}
      </div>
      <div class="demand-input-row" style="margin-top:8px;">
        <input class="glass-input" id="engine-feedback-input-${module}" placeholder="如：今天太累 / 只要15分钟 / 没器械 / 乳糖不耐 / 改成亲子游戏 / 换个室内版…" />
        <button type="button" class="mini-chip-btn primary" data-action="engine-feedback-send" data-module="${module}" ${o.cmid ? `data-cmid="${o.cmid}"` : ''}>应用微调</button>
      </div>
    </div>`;
  }

  function enginePlanHtml(module, entry, opts) {
    const o = opts || {};
    if (!entry || !entry.plan) return '';
    const plan = engineActivePlan(entry);
    const parsed = plan.parsed || entry.parsed || {};
    const today = D.todayKey();
    const rec = entry.records && entry.records[today];
    const metricsItems = (plan.metrics && Array.isArray(plan.metrics.items)) ? plan.metrics.items : [];
    const inferred = [].concat(parsed.inferred || [], (parsed.defaults || []).map(d => d.indexOf('已按') === 0 ? d : '已按默认：' + d));
    const alt = (entry.plan.alternatives || [])[Number(entry.altIndex) - 1];
    const totalTasks = (plan.tasks || []).length;
    const doneCount = Object.keys((entry.taskDone && entry.taskDone[today]) || {}).filter(k => entry.taskDone[today][k]).length;
    const sourceBadge = entry.source === 'api' ? 'DeepSeek AI 生成 · 已缓存' : entry.source === 'local-fallback' ? '本地规则兜底 · 已缓存' : entry.source === 'local-daily' ? '今日微调 · 本地缓存' : '本地规则 · 已缓存';
    const details = Array.isArray(plan.details) ? plan.details : [];
    const alts = Array.isArray(entry.plan.alternatives) ? entry.plan.alternatives : [];
    return `
      <div class="detail-section engine-plan">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <h4 style="margin:0;">今日方案${alt ? '（换一套：' + esc(alt.title) + '）' : ''}</h4>
          <span class="soft-tag">${esc(sourceBadge)}</span>
        </div>
        <div class="engine-title">${esc(plan.conclusion || plan.cardConclusion || '')}</div>
        ${alt && alt.desc ? `<div style="font-size:12px;color:var(--text-secondary);margin-bottom:6px;">${esc(alt.desc)}</div>` : ''}
        ${metricsItems.length ? `<div class="pill-row" style="margin:8px 0;">${metricsItems.map(m => `<span class="soft-tag">${esc(m.label)}：${esc(m.value)}</span>`).join('')}</div>` : ''}
        ${inferred.length ? `<div class="engine-inferred">${inferred.map(x => `<span class="soft-tag">${esc(x)}</span>`).join('')}</div>` : ''}
        <div class="engine-reasons">${(plan.reasons || []).map(r => `<div>· ${esc(r)}</div>`).join('')}</div>
        <div class="custom-tip-list engine-task-list">
          ${engineTaskRowsHtml(module, plan, entry, { allowToggle: o.allowToggle !== false, cmid: o.cmid })}
        </div>
        ${(Array.isArray(plan.keyPrompts) && plan.keyPrompts.length) || (Array.isArray(plan.examples) && plan.examples.length) ? `
          <details class="custom-details" style="margin-top:8px;">
            <summary>💡 关键提问 / 例子 / 执行话术（${esc((plan.keyPrompts || []).length + (plan.examples || []).length)}）</summary>
            <ul class="custom-detail-ul">${(plan.keyPrompts || []).map(x => `<li>${esc(x)}</li>`).join('')}${(plan.examples || []).map(x => `<li>例：${esc(x)}</li>`).join('')}</ul>
          </details>` : ''}
        ${details.length ? `
          <details class="custom-details" style="margin-top:8px;">
            <summary>📋 完整方案与备选（${details.length} 部分${alts.length ? ' · ' + alts.length + ' 个备选' : ''}）</summary>
            ${details.map(sec => `<div style="margin-top:8px;"><div style="font-weight:700;font-size:13px;">${esc(sec.heading || '')}</div><ul class="custom-detail-ul">${(sec.items || []).map(it => `<li>${esc(it)}</li>`).join('')}</ul></div>`).join('')}
            ${alts.length ? `<div style="margin-top:10px;"><div style="font-weight:700;font-size:13px;">同受众备选方案</div>${alts.map((a, i) => `<div style="font-size:12.5px;color:var(--text-secondary);margin-top:4px;">${i + 1}. <strong>${esc(a.title)}</strong>：${esc(a.desc || '')}</div>`).join('')}</div>` : ''}
          </details>` : ''}
        <div class="custom-safety" style="margin-top:10px;">⚠️ 安全与注意事项：${(plan.safetyTips || []).map(esc).join('；')}</div>
        ${engineFeedbackHtml(module, o)}
        ${(() => {
          const yKey = D.addDaysKey(-1);
          const yMap = (entry.taskDone && entry.taskDone[yKey]) || {};
          const yDone = Object.keys(yMap).filter(k => yMap[k]).length;
          if (doneCount === 0 && yDone === 0 && totalTasks > 0) {
            return '<div class="engine-skip-hint">昨天/今天都还没勾选也没关系：可以点「一句话微调」把任务调短，或点「换一套」换个时间/版本，不需要补打卡。</div>';
          }
          return '';
        })()}
        <div class="pill-row" style="margin-top:10px;">
          ${alts.length ? `<button type="button" class="mini-chip-btn primary" data-action="engine-alt" data-module="${module}" ${o.cmid ? `data-cmid="${o.cmid}"` : ''}>🔁 换一套（同受众不同版本）</button>` : ''}
          <span class="soft-tag">今日进度 ${doneCount}/${totalTasks || 1}</span>
        </div>
        ${o.noSticky ? '' : `
        <div class="engine-sticky">
          <input class="glass-input" id="engine-record-${module}" value="${esc((rec && rec.text) || '')}" placeholder="${esc((plan.recordFields && plan.recordFields.placeholder) || '记录今天完成了什么…')}" />
          <button type="button" class="glass-btn accent" data-action="engine-checkin" data-module="${module}" ${o.cmid ? `data-cmid="${o.cmid}"` : ''}>✓ 完成打卡 / 记录今天</button>
          ${rec ? `<div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">今日已记录：${esc(rec.text || '')}</div>` : ''}
        </div>`}
      </div>
    `;
  }

  async function engineGenerate(module, demandText, opts) {
    const o = opts || {};
    const E = D.DemandPlanEngine;
    const key = engineKey(module, o);
    const text = String(demandText || '').trim();
    const ctx0 = E.ContextResolver(state);
    const parsed = o.parsedOverride || E.IntentParser(module, text, o.fields || {}, state, ctx0);
    if (module === 'period') {
      state.period = state.period || {};
      if (parsed.dayOverride != null) state.period.lastStartDate = D.addDaysKey(-(parsed.dayOverride - 1));
      if (parsed.pain != null) state.period.painToday = parsed.pain;
      state.period.demandText = text;
    }
    if (module === 'sleep') {
      state.sleep = state.sleep || {};
      if (parsed.hours != null && (/(\d{1,2}(?:\.\d+)?)\s*(小时|h)/i.test(text) || /不足?6\s*(小时|h)|<6/.test(text))) {
        state.sleep.logs = state.sleep.logs || {};
        state.sleep.logs[D.todayKey()] = Object.assign({}, state.sleep.logs[D.todayKey()] || {}, { hours: parsed.hours, source: 'demand' });
      }
      state.sleep.demandText = text;
    }
    if (module === 'meals') {
      state.meals.prefs = Object.assign({}, state.meals.prefs || {}, {
        goal: parsed.goal || 'maintain', minutes: Number(parsed.minutes) || 20,
        ingredients: (parsed.ingredients || []).join(','), allergies: parsed.allergies || [],
        feel: parsed.feel || 'normal', demandText: text,
      });
    }
    if (module === 'fitness') {
      state.fitness.prefs = Object.assign({}, state.fitness.prefs || {}, {
        goal: parsed.goal || 'shape', focus: parsed.focus || 'full', level: parsed.level || 'beginner',
        equipment: parsed.equipment || 'none', quiet: !!parsed.quiet, feel: parsed.feel || 'normal',
        minutes: Number(parsed.minutes) || 15, demandText: text,
      });
    }
    const ctx = E.ContextResolver(state);
    const res = E.generateLocal(module, text, Object.assign({ ctx, parsed }, o.localOpts || {}), state);
    if (!res) { toast('暂时无法生成方案，请换一种说法'); return null; }
    let plan = res.plan, source = 'local', aiNote = '';
    if (engineAiReady()) {
      toast('正在调用 DeepSeek 生成方案（最多等待 8 秒）…');
      const ai = await E.generateWithAI({ module, demandText: parsed.raw || text, parsed: res.parsed, ctx, localPlan: plan, aiConfig: state.aiConfig, timeoutMs: 8000 });
      if (ai && ai.ok && ai.plan) { plan = ai.plan; source = 'api'; }
      else { source = 'local-fallback'; aiNote = ai && ai.error === 'timeout' ? 'AI 超时，已用本地规则兜底' : 'AI 暂不可用，已用本地规则兜底'; }
    }
    const prev = E.PlanCache.get(key) || {};
    const entry = E.PlanCache.set(key, Object.assign({}, prev, {
      key, module, demandText: parsed.raw || text,
      parsed: Object.assign({}, plan.parsed || res.parsed, { raw: parsed.raw || text }),
      plan, source, day: D.todayKey(), altIndex: 0,
      taskDone: prev.taskDone || {}, records: prev.records || {},
      feedback: (prev.feedback || []).concat(text ? [text] : []).slice(-10),
      opts: o.localOpts || {},
      contextStamp: engineContextStamp(module, ctx),
    }));
    D.saveState(state);
    if (activeModal) renderModalContent();
    renderAll();
    toast(source === 'api' ? '已由 DeepSeek 生成方案并缓存 ✅' : source === 'local-fallback' ? aiNote : '已按需求生成方案并缓存 ✅');
    return entry;
  }

  async function engineApplyFeedback(module, feedbackText, opts) {
    const o = opts || {};
    const E = D.DemandPlanEngine;
    const key = engineKey(module, o);
    const fbText = String(feedbackText || '').trim();
    if (!fbText) { toast('先输入想怎么调整，比如「今天太累」'); return null; }
    let prev = E.PlanCache.get(key);
    if (!prev) prev = engineEnsureEntry(module, o);
    if (!prev) return null;
    const ctx = E.ContextResolver(state);
    let parsed = Object.assign({}, prev.parsed || {});
    if (parsed.lessonInputs) parsed.lessonInputs = Object.assign({}, parsed.lessonInputs);
    const fb = E.FeedbackAdapter(module, parsed, fbText, state, ctx);
    parsed = fb.parsed;
    parsed.raw = prev.demandText || parsed.raw || '';
    if (module === 'period' && parsed.pain != null) { state.period = state.period || {}; state.period.painToday = parsed.pain; }
    if (module === 'fitness') {
      state.fitness.prefs = Object.assign({}, state.fitness.prefs || {}, {
        feel: parsed.gentle ? 'tired' : 'normal', level: parsed.level || 'beginner', equipment: parsed.equipment || 'none',
        minutes: Number(parsed.minutes) || state.fitness.prefs.minutes || 15, quiet: !!parsed.quiet, goal: parsed.goal || state.fitness.prefs.goal,
      });
    }
    if (module === 'meals' && Array.isArray(parsed.allergies)) {
      state.meals.prefs = Object.assign({}, state.meals.prefs || {}, { allergies: parsed.allergies, minutes: Number(parsed.minutes) || state.meals.prefs.minutes, demandText: prev.demandText || '' });
    }
    const ctx2 = E.ContextResolver(state);
    const res = E.generateLocal(module, prev.demandText || '', Object.assign({ ctx: ctx2, parsed }, prev.opts || {}), state);
    if (!res) return null;
    let plan = res.plan, source = 'local', aiNote = '';
    if (engineAiReady()) {
      toast('正在按你的微调重算方案（最多等待 8 秒）…');
      const ai = await E.generateWithAI({ module, demandText: (prev.demandText || '') + '；调整：' + fbText, parsed, ctx: ctx2, localPlan: plan, aiConfig: state.aiConfig, timeoutMs: 8000 });
      if (ai && ai.ok && ai.plan) { plan = ai.plan; source = 'api'; }
      else { source = 'local-fallback'; aiNote = ai && ai.error === 'timeout' ? 'AI 超时，已用本地规则兜底' : 'AI 暂不可用，已用本地规则兜底'; }
    }
    const summary = (fb.summary && fb.summary.length) ? fb.summary.join('、') : '调整方案';
    const fbReasons = (plan.reasons || []).filter(r => r && !/^已按你的微调「/.test(String(r)));
    plan.reasons = [`已按你的微调「${fbText}」重算：${summary}`].concat(fbReasons).slice(0, 4);
    state.feedbackHistory = Array.isArray(state.feedbackHistory) ? state.feedbackHistory : [];
    state.feedbackHistory.push(fb.historyItem);
    if (state.feedbackHistory.length > 40) state.feedbackHistory = state.feedbackHistory.slice(-40);
    const entry = E.PlanCache.set(key, Object.assign({}, prev, {
      key, module, parsed: Object.assign({}, plan.parsed || parsed, { raw: prev.demandText || '' }),
      plan, source, day: D.todayKey(), altIndex: 0,
      feedback: (prev.feedback || []).concat([fbText]).slice(-10), aiNote,
      contextStamp: engineContextStamp(module, ctx2),
    }));
    D.saveState(state);
    if (activeModal) renderModalContent();
    renderAll();
    toast(source === 'api' ? '已按微调重算（DeepSeek）✅' : source === 'local-fallback' ? aiNote : '已按你的微调重算方案 ✅');
    return entry;
  }

  async function engineAltBuiltin(module, opts) {
    const o = opts || {};
    const E = D.DemandPlanEngine;
    const key = engineKey(module, o);
    let entry = E.PlanCache.get(key) || engineEnsureEntry(module, o);
    if (!entry) return null;
    const alts = Array.isArray(entry.plan.alternatives) ? entry.plan.alternatives : [];
    if (!alts.length) { toast('当前方案没有更多同受众备选版本'); return null; }
    const ctx = E.ContextResolver(state);
    const currentIdx = Number(entry.altIndex) || 0;
    const nextIdx = (currentIdx + 1) % (alts.length + 1);
    if (engineAiReady()) {
      toast('正在调用 DeepSeek 换一套（最多等待 8 秒）…');
      const hint = nextIdx > 0
        ? `请生成同受众的备选版本「${alts[nextIdx - 1].title}」：${alts[nextIdx - 1].desc || ''}`
        : '请换一套同受众、不同安排的方案，不要换回通用模板';
      const parsed = Object.assign({}, entry.parsed || {}, { variant: nextIdx, altMode: true });
      const localRes = E.generateLocal(module, entry.demandText || '', { ctx, parsed, localOpts: entry.opts }, state);
      const localPlan = localRes ? localRes.plan : entry.plan;
      const ai = await E.generateWithAI({ module, demandText: (entry.demandText || '') + '；' + hint, parsed, ctx, localPlan, aiConfig: state.aiConfig, timeoutMs: 8000 });
      if (ai && ai.ok && ai.plan) {
        const ne = E.PlanCache.set(key, Object.assign({}, entry, { key, plan: ai.plan, parsed: Object.assign({}, ai.plan.parsed || parsed), source: 'api', day: D.todayKey(), altIndex: 0 }));
        D.saveState(state); if (activeModal) renderModalContent(); renderAll();
        toast('已由 DeepSeek 换一套同受众方案 ✅');
        return ne;
      }
      toast('AI 暂不可用，已切换本地同受众备选版本');
    }
    const ne = E.PlanCache.set(key, Object.assign({}, entry, { key, altIndex: nextIdx }));
    D.saveState(state);
    if (activeModal) renderModalContent();
    renderAll();
    if (nextIdx === 0) toast('已切回主方案'); else toast('已换一套：' + (alts[nextIdx - 1] && alts[nextIdx - 1].title || '备选版本'));
    return ne;
  }

  function engineToggleTask(module, index, opts) {
    const E = D.DemandPlanEngine;
    const key = engineKey(module, opts || {});
    const entry = E.PlanCache.get(key);
    if (!entry) return;
    const today = D.todayKey();
    entry.taskDone = entry.taskDone || {};
    const map = entry.taskDone[today] = entry.taskDone[today] || {};
    map[index] = !map[index];
    E.PlanCache.set(key, entry);
    if (activeModal) renderModalContent();
    renderAll();
  }

  function engineCheckin(module, opts) {
    const E = D.DemandPlanEngine;
    const key = engineKey(module, opts || {});
    const entry = E.PlanCache.get(key);
    if (!entry) return;
    const today = D.todayKey();
    const inp = document.getElementById('engine-record-' + module);
    const text = (inp && inp.value || '').trim() || ('完成「' + ((entry.plan && entry.plan.conclusion) || module) + '」');
    entry.records = entry.records || {};
    entry.records[today] = { text, at: new Date().toISOString() };
    E.PlanCache.set(key, entry);
    const plan = entry.plan || {};
    try {
      if (module === 'fitness') {
        const mins = parseInt((plan.metrics && plan.metrics.items || []).find(m => m.label === '时长') && (plan.metrics.items.find(m => m.label === '时长').value || ''), 10) || parseInt(plan.parsed && plan.parsed.minutes, 10) || 15;
        const gentle = !!(plan.parsed && (plan.parsed.gentle || plan.parsed.feel === 'tired'));
        const kcalM = (plan.metrics && plan.metrics.items || []).find(m => m.label === '预计消耗');
        const kcal = kcalM ? (parseInt(String(kcalM.value).replace(/[^\d]/g, ''), 10) || 60) : Math.round(mins * 5);
        state.fitness.logs[today] = { done: true, minutes: mins, calories: kcal, intensity: gentle ? '低' : (plan.parsed && plan.parsed.goal === 'muscle' ? '中高' : '中等'), note: text };
      } else if (module === 'meals') {
        const cur = Object.assign({ breakfast: false, lunch: false, dinner: false, note: '' }, state.meals.logs[today] || {});
        const h = new Date().getHours();
        const slot = h < 10 ? 'breakfast' : h < 15 ? 'lunch' : 'dinner';
        cur[slot] = true; cur.note = text;
        state.meals.logs[today] = cur;
      } else if (module === 'sleep') {
        state.sleep.logs = state.sleep.logs || {};
        state.sleep.logs[today] = Object.assign({ hours: 7.5, bedTime: '23:00', wakeTime: '07:15' }, state.sleep.logs[today] || {}, { note: text });
      } else if (module === 'period') {
        state.period = state.period || {};
        state.period.notes = state.period.notes || {};
        state.period.notes[today] = text;
        if (entry.parsed && entry.parsed.pain != null) state.period.painToday = entry.parsed.pain;
      }
    } catch (_) { /* 打卡写入失败不抛原始错误 */ }
    D.saveState(state);
    if (activeModal) renderModalContent();
    renderAll();
    try { fxApi.burst(window.innerWidth / 2, window.innerHeight - 120); playTone('celebrate'); } catch (_) {}
    toast('已记录今天并同步到首页 ✅');
  }

  function engineBriefLine(module) {
    const entry = D.DemandPlanEngine.PlanCache.get(engineKey(module));
    if (!entry || !entry.plan) return '';
    const p = entry.plan;
    return p.conclusion || p.cardConclusion || '';
  }

  function engineRefreshLocal(module, opts) {
    const E = D.DemandPlanEngine;
    const key = engineKey(module, opts || {});
    const prev = E.PlanCache.get(key);
    if (!prev) return;
    try {
      const parsed = Object.assign({}, prev.parsed || {});
      const res = E.generateLocal(module, prev.demandText || '', { ctx: E.ContextResolver(state), parsed, localOpts: prev.opts || {} }, state);
      if (res && res.plan) {
        prev.plan = res.plan; prev.parsed = res.parsed; prev.day = D.todayKey(); prev.source = 'local-cached';
        prev.contextStamp = engineContextStamp(module, E.ContextResolver(state));
        E.PlanCache.set(key, prev);
      }
    } catch (_) {}
  }

  /* 自定义/职业模块：统一的本地构建器，供生成、微调、换一套复用 */
  function customLocalPlanFor(cm, demandText, opts) {
    const o = opts || {};
    const E = D.DemandPlanEngine;
    const oldPlan = ensureCustomPlan(cm);
    const text = String(demandText || cm.goalInput || cm.name || '').trim();
    const ctx = E.ContextResolver(state);
    if (cm.occupationId && cm.presetId) {
      const specs = D.OCCUPATION_MODULE_SPECS[cm.occupationId] || [];
      const spec = specs.find(x => x.moduleId === cm.presetId);
      if (spec) {
        let inputs = o.inputsOverride || D.goalToOccupationInputs(cm.occupationId, cm.presetId, text, Object.assign({}, cm.moduleInputs || {}));
        if (cm.presetId === 'prepare_lesson' && o.lessonInputs) inputs = Object.assign({}, o.lessonInputs);
        const res = D.generateOccupationModulePlan(cm.occupationId, cm.presetId, inputs);
        if (res && res.plan) {
          const np = res.plan;
          np.lookup = oldPlan.lookup || np.lookup;
          np.icon = cm.icon || oldPlan.icon || np.icon;
          np.color = cm.color || oldPlan.color || np.color;
          np.occupationId = cm.occupationId;
          np.presetId = cm.presetId;
          if (cm.subtitle) np.subtitle = cm.subtitle;
          let parsedOverride;
          if (cm.presetId === 'prepare_lesson') {
            parsedOverride = E.IntentParser('lesson', text, res.inputs, state, ctx);
            parsedOverride.raw = text;
          } else {
            parsedOverride = E.IntentParser('custom', text, { domain: cm.occupationId, moduleId: cm.presetId }, state, ctx);
            parsedOverride.domain = cm.occupationId;
          }
          return {
            plan: np, inputs: res.inputs, parsedOverride,
            lessonInputs: cm.presetId === 'prepare_lesson'
              ? { grade: res.inputs.grade, subject: res.inputs.subject, topic: res.inputs.topic, minutes: res.inputs.minutes, method: res.inputs.method, level: res.inputs.level }
              : null,
            keyword: String(res.inputs.topic || res.inputs.keyword || res.inputs.direction || '').trim(),
          };
        }
      }
      // 无槽位生成器的职业预置模块：基于旧方案做规则化更新 / 反馈微调
      const cp = JSON.parse(JSON.stringify(oldPlan));
      const parsedFb = E.IntentParser('custom', text, { domain: cm.occupationId, moduleId: cm.presetId }, state, ctx);
      parsedFb.domain = cm.occupationId;
      if (o.feedbackText) {
        const fb = E.FeedbackAdapter('custom', parsedFb, o.feedbackText, state, ctx);
        return { plan: applyGenericFeedbackToPlan(cp, fb.flags, fb.summary, cm), parsedOverride: Object.assign({}, fb.parsed, { raw: text, domain: cm.occupationId }), inputs: cm.moduleInputs || {} };
      }
      let conclusion = '';
      let newTasks = null;
      const occ = cm.occupationId || '';
      if (occ === 'teacher' && /课|备课|上课|课件|教学|讲/.test(text)) {
        conclusion = `按你的需求「${text}」：先定教学目标与重点，再准备课件/教案，课前检查设备并护嗓`;
        newTasks = [
          { title: '明确教学目标与重点', desc: '写下一节课学生要学会的 2~3 个重点', amountOrDuration: '10 分钟', tips: '围绕重点删繁就简', alternatives: ['参考往届教案快速调整'] },
          { title: '准备课件 / 教案与练习', desc: '按目标准备讲授内容、例题或课堂活动', amountOrDuration: '20~30 分钟', tips: '留出互动或练习时间', alternatives: ['先准备核心 15 分钟内容'] },
          { title: '检查教室设备与教具', desc: '提前 10 分钟到教室：投影/电脑/翻页笔/板书用品', amountOrDuration: '课前 10 分钟', tips: '带备用 U 盘或云端备份', alternatives: ['提前把课件同步到手机热点备用'] },
          { title: '课前护嗓与状态准备', desc: '喝几口温水，做 3 次深呼吸，放慢语速进课堂', amountOrDuration: '5 分钟', tips: '课间也记得补水', alternatives: ['用扩音器减轻嗓音负担'] },
        ];
      } else if (occ === 'teacher' && /嗓|站|累|腿|肩|健康|护/.test(text)) {
        conclusion = `按你的需求「${text}」：课间喝温水护嗓 + 踝泵伸展缓解久站，别硬扛`;
      } else if (occ === 'lawyer' && /案件|期限|截止|证据|开庭/.test(text)) {
        conclusion = `按你的需求「${text}」：先核对最紧急的期限，再检查对应证据与文书材料`;
      } else if ((occ === 'researcher' || occ === 'student') && /论文|文献|读|笔记|摘要/.test(text)) {
        conclusion = `按你的需求「${text}」：先定关键词，再读 1 篇摘要并记 3 条笔记`;
      } else if ((occ === 'office' || occ === 'freelance' || occ === 'researcher' || occ === 'student') && /专注|拖延|效率|写不进去/.test(text)) {
        conclusion = `按你的需求「${text}」：手机拿远，先做一个 25 分钟专注块，只做一件事`;
      } else {
        const firstTask = (cp.tasks && cp.tasks[0] && cp.tasks[0].title) || cm.name;
        conclusion = `按你的需求「${text}」：结合「${cm.name}」，今天先完成「${firstTask}」，做完在下方记录一句感受`;
      }
      cp.userGoal = text;
      cp.conclusion = conclusion;
      cp.cardConclusion = conclusion;
      cp.reasons = [`你提到「${text}」，已按「${cp.category || cm.name}」方向更新推荐方案`].concat((cp.reasons || []).slice(1)).slice(0, 3);
      if (newTasks) {
        cp.tasks = newTasks.map(t => Object.assign({ desc: '', tips: '', alternatives: [] }, t));
        cp.dailyTips = cp.tasks.map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.tips || t.desc }));
      }
      return { plan: cp, parsedOverride: parsedFb, inputs: cm.moduleInputs || {} };
    }
    if (oldPlan.type === 'scene' && oldPlan.sceneKey) {
      let vals = Object.assign({}, oldPlan.sceneValues || {});
      if (oldPlan.sceneKey === '通用规划' && !o.promptsOverride) {
        let p = D.buildCustomModulePlan({ name: cm.name, category: 'auto', extra: text, userGoal: text, prompts: { goal: text, info: '', time: '' } });
        return { plan: p, parsedOverride: E.IntentParser('custom', text, {}, state, ctx) };
      }
      const parsedVals = o.promptsOverride || D.parseSceneGoalValues(oldPlan.sceneKey, text);
      vals = Object.assign(vals, parsedVals);
      let p = D.buildCustomModulePlan({ name: cm.name, category: oldPlan.sceneKey, extra: oldPlan.extra || '', userGoal: text, prompts: vals });
      p.extra = oldPlan.extra || '';
      return { plan: p, parsedOverride: E.IntentParser('custom', text, {}, state, ctx) };
    }
    // 日常习惯 / 未知词 / 宠物 / 小宠等：直接用统一本地规则生成
    const fbFlags = D.DemandPlanEngine.parseFeedbackFlags(text);
    const looksFeedback = !o.isFeedback && fbFlags.summary && fbFlags.summary.length && text.length <= 16 && !/给|布置|准备.*面试|笼子|喂猫|喂狗|旅游|装修|搬家/.test(text);
    const useFreshName = !o.isFeedback && !looksFeedback && text && text !== cm.name;
    const extraText = (o.isFeedback || looksFeedback) ? ((cm.extra || '') + ' ' + (o.feedbackText || text)).trim() : text;
    let p = D.buildCustomModulePlan({
      name: useFreshName ? text : cm.name,
      category: (o.isFeedback && !looksFeedback) ? (cm.category || 'auto') : 'auto',
      extra: useFreshName ? '' : ((o.isFeedback || looksFeedback) ? extraText : (cm.extra && text === cm.name ? cm.extra : text)),
      userGoal: text || cm.name, prompts: o.promptsOverride,
    });
    if (looksFeedback) p = applyGenericFeedbackToPlan(p, fbFlags, fbFlags.summary, cm);
    return { plan: p, parsedOverride: E.IntentParser('custom', text, { domain: '', moduleId: cm.presetId || '' }, state, ctx) };
  }

  function applyGenericFeedbackToPlan(plan, flags, summary, cm) {
    const p = JSON.parse(JSON.stringify(plan || {}));
    if (!p.tasks || !Array.isArray(p.tasks)) return p;
    const shorten = flags.minutes || (flags.shorter ? 8 : null);
    if (shorten) {
      p.tasks = p.tasks.map(t => {
        const a = String(t.amountOrDuration || '');
        const mm = a.match(/(\d{1,3})\s*分钟/);
        if (mm) {
          const v = Math.max(3, Math.min(parseInt(mm[1], 10), shorten));
          t.amountOrDuration = a.replace(mm[0], v + ' 分钟');
        }
        return t;
      });
      p.conclusion = `简化版（约 ${shorten} 分钟）：${p.conclusion || ''}`.slice(0, 90);
      p.cardConclusion = p.conclusion;
    }
    if (flags.gentle || flags.easier) {
      p.tasks = p.tasks.slice(0, Math.max(3, Math.min(p.tasks.length, 4))).map((t, i) => {
        if (i === 0) t.tips = (t.tips || '') + '（今天降低难度：先做最容易的一半即可）';
        return t;
      });
      p.conclusion = `轻量版：${p.conclusion || ''}`.slice(0, 90);
      p.cardConclusion = p.conclusion;
    }
    if (flags.lactose) {
      p.safetyTips = (p.safetyTips || []).concat(['已按「乳糖不耐」排除乳制品：饮品换无糖豆浆/燕麦奶/无乳糖牛奶，避开奶油、黄油、奶酪、奶茶']);
      if (p.tasks && p.tasks.some(t => /牛奶|酸奶|奶酪/.test(String(t.desc || '') + String(t.title || '')))) {
        p.tasks = p.tasks.map(t => {
          t.desc = String(t.desc || '').replace(/牛奶/g, '无糖豆浆').replace(/酸奶/g, '无乳糖酸奶');
          return t;
        });
      }
    }
    if (flags.noEquipment) {
      p.safetyTips = (p.safetyTips || []).concat(['已按「无器械」调整：只用徒手动作/日常物品代替器械']);
    }
    p.reasons = [`已按微调「${flags.raw || ''}」重算：${(summary && summary.length) ? summary.join('、') : '调整方案'}`].concat((p.reasons || []).filter(Boolean)).slice(0, 4);
    p.updatedAt = new Date().toISOString();
    return p;
  }

  async function customRegenerate(cm, demandText, opts) {
    const o = opts || {};
    const draft = String(demandText || cm.goalInput || cm.name || '').trim();
    const local = customLocalPlanFor(cm, draft, { inputsOverride: o.inputsOverride, promptsOverride: o.promptsOverride, lessonInputs: o.lessonInputs });
    if (!local) return null;
    const res = await engineFinalizeCustom(cm, draft, local.plan, {
      parsedOverride: o.parsedOverride || local.parsedOverride,
      lessonInputs: o.lessonInputs || local.lessonInputs,
      moduleInputs: o.moduleInputs || local.inputs,
      feedbackText: o.feedbackText,
      silent: false,
    });
    if (local.keyword) {
      cm.lookupKeyword = local.keyword;
      cm.lookupKeywords = Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : [];
      if (!cm.lookupKeywords.some(x => (typeof x === 'string' ? x : x.text) === local.keyword)) {
        cm.lookupKeywords.unshift({ text: local.keyword, at: D.todayKey() });
        D.saveState(state);
      }
    }
    return res;
  }

  async function customApplyEngineFeedback(cm, feedbackText) {
    const E = D.DemandPlanEngine;
    const text = String(feedbackText || '').trim();
    if (!text) { toast('先输入想怎么微调，比如「今天太累」'); return; }
    const baseText = cm.goalInput || (cm.plan && cm.plan.userGoal) || cm.name;
    const ctx = E.ContextResolver(state);
    let parsed;
    if (cm.plan && cm.plan.parsed) parsed = JSON.parse(JSON.stringify(cm.plan.parsed));
    else parsed = E.IntentParser(cm.presetId === 'prepare_lesson' ? 'lesson' : 'custom', baseText, Object.assign({ domain: cm.occupationId || '' }, cm.moduleInputs || {}), state, ctx);
    if (!parsed || !parsed.raw) parsed.raw = baseText;
    if (parsed.lessonInputs) parsed.lessonInputs = Object.assign({}, parsed.lessonInputs);
    const fbMod = cm.presetId === 'prepare_lesson' ? 'lesson' : 'custom';
    const fb = E.FeedbackAdapter(fbMod, parsed, text, state, ctx);
    parsed = fb.parsed;
    parsed.domain = cm.occupationId || parsed.domain;
    parsed.raw = baseText;

    let local;
    if (cm.presetId === 'prepare_lesson') {
      const li = parsed.lessonInputs || {};
      const res = D.generateOccupationModulePlan('teacher', 'prepare_lesson', li);
      local = {
        plan: res ? res.plan : customLocalPlanFor(cm, baseText, {}).plan,
        parsedOverride: parsed, lessonInputs: li, inputs: li,
      };
    } else if (parsed.lessonInputs) {
      const res = D.generateOccupationModulePlan(cm.occupationId, cm.presetId, parsed.lessonInputs);
      local = { plan: res ? res.plan : customLocalPlanFor(cm, baseText, {}).plan, parsedOverride: parsed, lessonInputs: parsed.lessonInputs, inputs: parsed.lessonInputs };
    } else {
      local = customLocalPlanFor(cm, baseText, { isFeedback: true, feedbackText: text });
      local.parsedOverride = parsed;
      // 纯习惯/场景类：应用通用反馈变换
      const specs = D.OCCUPATION_MODULE_SPECS[cm.occupationId || ''] || [];
      const hasSpec = cm.occupationId && cm.presetId && specs.some(x => x.moduleId === cm.presetId);
      if (!hasSpec) local.plan = applyGenericFeedbackToPlan(local.plan, fb.flags, fb.summary, cm);
    }
    state.feedbackHistory = Array.isArray(state.feedbackHistory) ? state.feedbackHistory : [];
    state.feedbackHistory.push(fb.historyItem);
    if (state.feedbackHistory.length > 40) state.feedbackHistory = state.feedbackHistory.slice(-40);
    const res = await engineFinalizeCustom(cm, baseText, local.plan, {
      parsedOverride: local.parsedOverride || parsed,
      lessonInputs: local.lessonInputs,
      moduleInputs: local.inputs || cm.moduleInputs,
      feedbackText: text,
    });
    return res;
  }

  async function customAltUnified(cm) {
    const E = D.DemandPlanEngine;
    const plan = ensureCustomPlan(cm);
    const alts = Array.isArray(plan.alternatives) ? plan.alternatives : [];
    if (!alts.length) { toast('当前方案没有更多同受众备选版本'); return; }
    const next = ((Number(plan.altIndex) || 0) + 1) % (alts.length + 1);
    const demand = cm.goalInput || (plan.parsed && plan.parsed.raw) || cm.name;
    if (engineAiReady()) {
      toast('正在调用 DeepSeek 换一套（最多等待 8 秒）…');
      const ctx = E.ContextResolver(state);
      const parsed = Object.assign({}, plan.parsed || E.IntentParser('custom', demand, { domain: cm.occupationId || '', moduleId: cm.presetId || '' }, state, ctx));
      parsed.domain = cm.occupationId || parsed.domain || '';
      if (cm.presetId === 'prepare_lesson' && parsed.lessonInputs) parsed.lessonInputs = Object.assign({}, parsed.lessonInputs);
      parsed.variant = next;
      const hint = next > 0
        ? `请生成同受众的备选版本「${alts[next - 1].title}」：${alts[next - 1].desc || ''}`
        : '请换一套同受众、不同安排的方案，不能换回通用模板';
      const ai = await E.generateWithAI({ module: 'custom', demandText: demand + '；' + hint, parsed, ctx, localPlan: plan, aiConfig: state.aiConfig, timeoutMs: 8000 });
      if (ai && ai.ok && ai.plan) {
        const np = ai.plan;
        np.lookup = plan.lookup || np.lookup;
        np.icon = cm.icon || plan.icon || np.icon;
        np.color = cm.color || plan.color || np.color;
        np.occupationId = cm.occupationId || np.occupationId;
        np.presetId = cm.presetId || np.presetId;
        if (cm.subtitle) np.subtitle = cm.subtitle;
        np.altIndex = 0;
        cm.plan = np; cm.category = np.category || cm.category;
        const key = 'custom:' + cm.id; const prev = E.PlanCache.get(key) || {};
        E.PlanCache.set(key, Object.assign({}, prev, { key, module: 'custom', cmid: cm.id, demandText: demand, parsed: np.parsed || parsed, plan: np, source: 'api', day: D.todayKey(), altIndex: 0, taskDone: prev.taskDone || {}, records: prev.records || {} }));
        D.saveState(state); renderModalContent(); renderAll();
        toast('已由 DeepSeek 换一套同受众方案 ✅');
        return;
      }
      toast('AI 暂不可用，已切换本地同受众备选版本');
    }
    plan.altIndex = next;
    D.saveState(state);
    const key = 'custom:' + cm.id; const prev = D.DemandPlanEngine.PlanCache.get(key);
    if (prev) D.DemandPlanEngine.PlanCache.set(key, Object.assign({}, prev, { plan: Object.assign({}, prev.plan, { altIndex: next }) }));
    renderModalContent(); renderAll();
    toast(plan.altIndex === 0 ? '已切回主方案' : '已换成备选方案「' + (alts[plan.altIndex - 1].title || '') + '」');
  }


  async function engineFinalizeCustom(cm, demandText, localPlan, opts) {
    const o = opts || {};
    const E = D.DemandPlanEngine;
    const key = 'custom:' + cm.id;
    const draft = String(demandText || cm.goalInput || cm.name || '').trim();
    const ctx0 = E.ContextResolver(state);
    let parsed = o.parsedOverride;
    if (!parsed) {
      parsed = E.IntentParser('custom', draft, { domain: cm.occupationId || '', moduleId: cm.presetId || '', category: cm.category || '' }, state, ctx0);
      if (!parsed.inferred || !parsed.inferred.length) parsed.inferred = ['已解析你的具体需求'];
    }
    if (cm.occupationId) parsed.domain = cm.occupationId;
    if (cm.presetId === 'prepare_lesson' && o.lessonInputs) {
      parsed = E.IntentParser('lesson', draft, o.lessonInputs, state, ctx0);
      parsed.domain = 'teacher';
      parsed.raw = draft;
    }
    if (o.feedbackText) {
      const fbMod = cm.presetId === 'prepare_lesson' ? 'lesson' : 'custom';
      const fb = E.FeedbackAdapter(fbMod, parsed, o.feedbackText, state, ctx0);
      parsed = fb.parsed; parsed.domain = cm.occupationId || parsed.domain; parsed.raw = draft;
      o._fb = fb;
    }
    let plan = E.normalizeEnginePlan(localPlan, 'custom', parsed, ctx0, localPlan);
    let source = 'local', aiNote = '';
    if (engineAiReady() && !o.noAI) {
      toast('正在调用 DeepSeek 生成方案（最多等待 8 秒）…');
      const ai = await E.generateWithAI({ module: 'custom', demandText: draft, parsed, ctx: ctx0, localPlan: plan, aiConfig: state.aiConfig, timeoutMs: 8000 });
      if (ai && ai.ok && ai.plan) { plan = ai.plan; source = 'api'; }
      else { source = 'local-fallback'; aiNote = ai && ai.error === 'timeout' ? 'AI 超时，已用本地规则兜底' : 'AI 暂不可用，已用本地规则兜底'; }
    }
    plan.lookup = localPlan.lookup || plan.lookup;
    plan.occupationId = cm.occupationId || plan.occupationId;
    plan.presetId = cm.presetId || plan.presetId;
    plan.icon = cm.icon || plan.icon;
    plan.color = cm.color || plan.color;
    if (cm.subtitle) plan.subtitle = cm.subtitle;
    if (o.lessonInputs) plan.parsed = Object.assign({}, plan.parsed || {}, { lesson: o.lessonInputs, grade: o.lessonInputs.grade, subject: o.lessonInputs.subject, topic: o.lessonInputs.topic });
    if (o.moduleInputs) cm.moduleInputs = o.moduleInputs;
    plan.altIndex = 0;
    cm.plan = plan;
    cm.category = plan.category || cm.category;
    if (draft) cm.goalInput = draft;
    if (o.feedbackText) {
      const fb = o._fb;
      const fbReasons = (plan.reasons || []).filter(r => r && !/^已按你的微调「/.test(String(r)));
      plan.reasons = [`已按你的微调「${o.feedbackText}」重算：${(fb.summary && fb.summary.length) ? fb.summary.join('、') : '调整方案'}`].concat(fbReasons).slice(0, 4);
      state.feedbackHistory = Array.isArray(state.feedbackHistory) ? state.feedbackHistory : [];
      state.feedbackHistory.push(fb.historyItem);
      if (state.feedbackHistory.length > 40) state.feedbackHistory = state.feedbackHistory.slice(-40);
    }
    const prev = E.PlanCache.get(key) || {};
    E.PlanCache.set(key, Object.assign({}, prev, {
      key, module: 'custom', cmid: cm.id, demandText: draft,
      parsed: Object.assign({}, plan.parsed || parsed, { raw: draft }),
      plan, source, day: D.todayKey(), taskDone: prev.taskDone || {}, records: prev.records || {},
      feedback: (prev.feedback || []).concat(o.feedbackText ? [o.feedbackText] : []).slice(-10),
      opts: o.localOpts || {},
    }));
    D.saveState(state);
    if (!o.noRender) {
      if (activeModal && activeModal.startsWith('custom:')) renderModalContent();
      renderAll();
    }
    if (!o.silent) {
      toast(source === 'api' ? `已由 DeepSeek 生成「${cm.name}」方案 ✅`
        : source === 'local-fallback' ? aiNote
        : (o.feedbackText ? `已按微调更新「${cm.name}」方案 ✅` : `已按需求生成「${cm.name}」方案 ✅`));
    }
    return { plan, source, parsed };
  }


  /* ---------- 职业自适应：可见自定义模块 / 切换职业 ---------- */
  function visibleCustomModules() {
    const occ = state.occupationId || 'office';
    return (state.customModules || []).filter(cm => !cm.occupationId || cm.occupationId === occ);
  }

  function applyOccupation(id) {
    const preset = D.getOccupationPreset(id);
    state.occupationId = preset.id;
    state.occupationChosen = true;
    const regIds = D.MODULE_REGISTRY.map(m => m.id);
    const order = [];
    (preset.moduleOrder || []).forEach(x => { if (regIds.includes(x) && !order.includes(x)) order.push(x); });
    regIds.forEach(x => { if (!order.includes(x)) order.push(x); });
    state.moduleOrder = order;
    // 首页混排顺序：内置模块 + 职业预置模块按职业卡片顺序交错
    const builtinTokens = new Set();
    const cardOrder = [];
    (preset.cardOrder || preset.moduleOrder || []).forEach(tok => {
      if (tok.startsWith('preset:')) { cardOrder.push(tok); }
      else if (regIds.includes(tok) && !builtinTokens.has(tok)) { builtinTokens.add(tok); cardOrder.push(tok); }
    });
    order.forEach(id => { if (!builtinTokens.has(id)) { builtinTokens.add(id); cardOrder.push(id); } });
    state.cardOrder = cardOrder;
    state.enabledModules = state.enabledModules || {};
    const enabled = preset.defaultEnabled || [];
    regIds.forEach(x => { state.enabledModules[x] = enabled.includes(x); });
    // 预置职业自定义模块（CustomModulePlan）：不存在则新增；旧版本则升级方案但保留历史记录/输入/关键词
    state.customModules = state.customModules || [];
    D.buildOccupationPresetModules(preset.id).forEach(pm => {
      const existing = state.customModules.find(c => c.presetId === pm.presetId && c.occupationId === preset.id);
      if (!existing) {
        state.customModules.push(pm);
      } else if (existing.presetVersion !== pm.presetVersion) {
        const keep = {
          records: existing.records, checkIns: existing.checkIns, taskDone: existing.taskDone,
          lookupKeywords: existing.lookupKeywords, lookupKeyword: existing.lookupKeyword,
          lookupSummary: existing.lookupSummary, moduleInputs: existing.moduleInputs, goalInput: existing.goalInput,
        };
        Object.assign(existing, pm, keep);
        existing.presetVersion = pm.presetVersion;
      }
    });
    // 零输入职业待办模板：标题不存在时补进待办（保留已有历史待办）
    if (Array.isArray(preset.tasksTemplate)) {
      state.tasks = state.tasks || [];
      const baseTs = Date.now();
      preset.tasksTemplate.forEach((t, i) => {
        if (!state.tasks.some(x => x.title === t.title)) {
          state.tasks.push({ id: 't_occ_' + preset.id + '_' + baseTs + '_' + i, title: t.title, category: 'work', priority: t.priority || 2, done: false, dueAt: null });
        }
      });
    }
    D.saveState(state);
  }

  /* 自定义模块统一统计：今日完成度 + 近 7 天记录 */
  function customModuleStats(cm, plan, today) {
    const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
    const todayMap = (cm.taskDone && cm.taskDone[today]) || {};
    const doneToday = tasks.reduce((a, _, i) => a + (todayMap[i] ? 1 : 0), 0);
    const recToday = !!(cm.records && cm.records[today]);
    const pct = tasks.length ? Math.round(doneToday / tasks.length * 100) : (recToday ? 100 : 0);
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const dk = D.addDaysKey(-i);
      const map = (cm.taskDone && cm.taskDone[dk]) || {};
      let count = Object.keys(map).filter(k => map[k]).length;
      if (!count && cm.records && cm.records[dk]) count = 1;
      days.push({ label: dk.slice(5), value: count });
    }
    return { tasks, doneToday, pct, days, recToday };
  }

  /* 可选的 AI 增强：仅在配置了云端 API 且用户主动点击/重新生成时调用；失败自动保留本地方案 */
  async function enhanceCustomPlanWithAI(cm) {
    const cfg = state.aiConfig || {};
    if (!cfg.apiKey) { toast('未配置 API Key，继续使用本地生成的方案'); return; }
    const plan = ensureCustomPlan(cm);
    toast('正在请小智增强方案…');
    try {
      const endpoint = String(cfg.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '') + '/chat/completions';
      const sceneInfo = plan.type === 'scene'
        ? `\n场景类型：${plan.sceneLabel || plan.category}；用户填写的关键信息：${JSON.stringify(plan.sceneValues || {})}\n请生成更具体、贴合该目的地/条件的内容，details 按场景分栏（例如旅游：特色美食、周边住宿、行程建议、行前清单）。`
        : '';
      const isLesson = plan.presetId === 'prepare_lesson' || (cm.occupationId === 'teacher' && /备课|教学/.test(cm.name + plan.category));
      const lessonRule = isLesson ? (() => {
        const gi = cm.moduleInputs || {};
        const grade = String(gi.grade || '').trim();
        if (/幼儿园|学前|小班|中班|大班/.test(grade)) {
          return `\n【学段硬约束·幼儿园】必须游戏化、实物化、故事化（积木/水果/手指/图片/小篮子），严禁“自学教材”“刷题”“大量抽象算式训练”“讲练结合先讲清核心”；总时长 15~20 分钟且不超过 25 分钟；tasks 必须是 4~5 个 3~5 分钟的短环节（含律动/互动/手指谣），作业为亲子小游戏；不得出现“45分钟”“通用学科”“通用年级”“本节课课题”等占位词。`;
        }
        if (/小学低年级|[一二]年级/.test(grade)) {
          return `\n【学段硬约束·小学低年级】具体情境 + 动手操作 + 口头表达，少书面；默认 25~30 分钟；tasks 4 个环节；不得出现占位词。`;
        }
        return `\n【学段约束】按“${grade || '用户学段'}”设计：小学高年级/初中可导入—新授—练习—小结并分层作业；高中/大学成人以案例、讨论、项目实践为主；不得出现“通用学科”“通用年级”“本节课课题”等占位词。`;
      })() : '';
      const prompt = `请根据下面这个个人自定义模块，输出严格 JSON（只返回 JSON 本体，不要其他文字）。
模块名称：${cm.name}；类别：${plan.category}；职业：${cm.occupationId || state.occupationId || ''}；用户需求：${plan.userGoal || cm.name}；本地已有方案：${JSON.stringify({ conclusion: plan.conclusion, tasks: plan.tasks, safetyTips: plan.safetyTips })}${sceneInfo}${lessonRule}
JSON 格式：
{"conclusion":"一句话结论","reasons":["为什么这样推荐，引用用户需求"],"tasks":[{"title":"","desc":"","amountOrDuration":"15分钟/8次/每天1次","tips":"","alternatives":[""]}],"safetyTips":["..."],"alternatives":[{"title":"","desc":"","tips":[{"title":"","durationOrAmount":"","keyPoint":""}]}],"metrics":{"items":[{"label":"","value":""}]},"library":[{"category":"","title":"","desc":""}]}
要求：tasks 3~6 条、reasons 2~4 条、safetyTips 至少 1 条、内容具体可执行、有安全边界，文案精准到对象；严禁编造实时论文/法条/判例信息。`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
        body: JSON.stringify({ model: cfg.model || 'deepseek-chat', messages: [{ role: 'user', content: prompt }], temperature: 0.4 }),
      });
      if (!res.ok) throw new Error('接口请求失败');
      const json = await res.json();
      const content = (json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || '';
      const m = content.match(/\{[\s\S]*\}/);
      const obj = JSON.parse(m ? m[0] : content);
      if (!Array.isArray(obj.tasks) || !obj.tasks.length) throw new Error('返回格式不完整');
      if (isLesson) {
        const txt = JSON.stringify(obj);
        if (/45\s*分钟/.test(txt) && /幼儿园|学前|小班|中班|大班/.test(String((cm.moduleInputs || {}).grade || ''))) throw new Error('学段约束不满足');
        if (/自学教材|书面刷题|通用学科|通用年级|本节课课题|易混点与实际应用/.test(txt)) throw new Error('学段约束不满足');
      }
      const merged = Object.assign({}, plan, {
        conclusion: String(obj.conclusion || plan.conclusion),
        cardConclusion: String(obj.conclusion || plan.conclusion),
        cardReason: String((Array.isArray(obj.reasons) && obj.reasons[0]) || plan.cardReason || ''),
        reasons: Array.isArray(obj.reasons) && obj.reasons.length ? obj.reasons.filter(Boolean).slice(0, 4) : plan.reasons,
        tasks: obj.tasks.slice(0, 6).map(t => ({
          title: String(t.title || '今日任务'),
          desc: String(t.desc || t.tips || ''),
          amountOrDuration: String(t.amountOrDuration || '10 分钟'),
          tips: String(t.tips || t.desc || ''),
          alternatives: Array.isArray(t.alternatives) ? t.alternatives.map(String) : [],
        })),
        safetyTips: (Array.isArray(obj.safetyTips) && obj.safetyTips.length) ? obj.safetyTips : plan.safetyTips,
        alternatives: (Array.isArray(obj.alternatives) && obj.alternatives.length) ? obj.alternatives : plan.alternatives,
        metrics: (obj.metrics && Array.isArray(obj.metrics.items)) ? {
          items: obj.metrics.items.slice(0, 6),
          dailyTarget: (plan.metrics && plan.metrics.dailyTarget) || obj.metrics.dailyTarget || obj.tasks.length,
          unit: obj.metrics.unit || (plan.metrics && plan.metrics.unit) || '项',
          track: 'tasks',
        } : plan.metrics,
        library: (Array.isArray(obj.library) && obj.library.length) ? obj.library : plan.library,
        altIndex: 0,
        updatedAt: new Date().toISOString(),
      });
      cm.plan = D.finalizeCustomPlan(merged, { name: cm.name, userGoal: plan.userGoal || cm.name, text: cm.name + ' ' + (plan.userGoal || '') });
      cm.plan.icon = plan.icon || cm.plan.icon;
      cm.plan.color = plan.color || cm.plan.color;
      D.saveState(state);
      if (activeModal && activeModal.startsWith('custom:')) renderModalContent();
      renderAll();
      toast('已用小智 AI 增强方案');
    } catch (err) {
      // 失败必须保留本地生成的方案
      toast('AI 增强失败，已保留本地生成的方案');
    }
  }

  /* 检索类模块：从自然语言需求中提取关键词（如“帮我找近一周大模型论文” → 大模型） */
  function extractLookupKeyword(text) {
    const q = String(text || '').trim();
    const cleaned = q
      .replace(/帮我|请|麻烦|搜索|检索|查找|找一下|找|查一下|查|一下|关于|相关|最近的|最近|近一周|近一月|最新的|最新|论文|文献|文章|资料|案例|法条|法规|看看|了解|的/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || q;
  }

  /* 用关键词更新检索类 CustomModulePlan（更新结论/理由/任务，不编造具体内容） */
  function patchLookupPlanWithKeyword(cm, kw, rawGoal) {
    const plan = ensureCustomPlan(cm);
    const k = String(kw || '').trim();
    if (!k) return false;
    cm.lookupKeyword = k;
    cm.lookupKeywords = Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : [];
    if (!cm.lookupKeywords.some(x => (typeof x === 'string' ? x : x.text) === k)) {
      cm.lookupKeywords.unshift({ text: k, at: D.todayKey() });
    }
    const goal = String(rawGoal || k).trim();
    const recent = /近一周|最近|最新|一周内/.test(goal) ? '近一周' : '';
    const planType = plan.category === '法律检索' ? '法规/判例检索' : plan.category === '科研动态' ? '领域动态' : '论文检索';
    plan.userGoal = goal;
    plan.conclusion = `围绕「${k}」的${recent ? '近一周' : '今日'}${planType}计划：保存关键词 → 打开官方入口检索 → 筛选 2~3 条并核对原文 → 记录要点与疑问`;
    plan.cardConclusion = plan.conclusion;
    plan.reasons = [
      `你提到「${goal}」，已按「${plan.category || cm.name}」方向生成${recent || '今日'}检索/阅读计划`,
      ...(Array.isArray(plan.reasons) ? plan.reasons.slice(1) : []),
    ];
    if (plan.reasons.length < 2) plan.reasons.push('本地不编造实时论文/法条，检索结果以官方来源为准');
    const tasks = Array.isArray(plan.tasks) ? plan.tasks.map(t => Object.assign({}, t)) : [];
    if (tasks[0]) { tasks[0].title = '确定并保存检索关键词'; tasks[0].desc = `当前关键词：「${k}」，可补充同义词或英文词`; tasks[0].tips = '点击上方「保存关键词」可随时复用'; }
    if (tasks[1]) { tasks[1].title = `用官方入口检索「${k}」`; tasks[1].desc = `${recent ? '按时间排序筛选' + recent + '发布/更新的内容' : '检索并筛选 2~3 条最相关的内容'}，核对原文与官方来源`; }
    plan.tasks = tasks;
    if (tasks.length) plan.dailyTips = tasks.slice(0, 3).map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration || '', keyPoint: t.desc || t.tips || '' }));
    plan.updatedAt = new Date().toISOString();
    D.saveState(state);
    return true;
  }

  /* 职业预置模块（非检索类）：先解析对象/场景/约束，再调用职业生成器；保留职业属性与历史记录 */
  function applyOccupationPresetGoal(cm, goalText) {
    const plan = ensureCustomPlan(cm);
    const g = String(goalText || '').trim();
    const occ = cm.occupationId || state.occupationId || 'office';
    const hadLookup = !!plan.lookup;

    // 有输入槽位的职业模块（备课助手/课堂管理/备考/案件/文书/科研/日程/周报）：解析自然语言 → 结构化 inputs → 生成
    if (cm.presetId && typeof D.goalToOccupationInputs === 'function') {
      const parsed = D.goalToOccupationInputs(occ, cm.presetId, g, cm.moduleInputs || {});
      const res = D.generateOccupationModulePlan(occ, cm.presetId, parsed);
      if (res && res.plan) {
        const np = res.plan;
        np.lookup = plan.lookup || np.lookup;
        np.icon = plan.icon || np.icon;
        np.color = plan.color || np.color;
        np.occupationId = occ;
        np.presetId = cm.presetId;
        np.subtitle = cm.subtitle || plan.subtitle || np.subtitle;
        np.altIndex = 0;
        cm.plan = np;
        cm.moduleInputs = res.inputs;
        cm.goalInput = g;
        cm.category = np.category || cm.category;
        const kw = String(res.inputs.topic || res.inputs.keyword || res.inputs.direction || '').trim();
        if (hadLookup && kw) {
          cm.lookupKeyword = kw;
          cm.lookupKeywords = Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : [];
          if (!cm.lookupKeywords.some(x => (typeof x === 'string' ? x : x.text) === kw)) cm.lookupKeywords.unshift({ text: kw, at: D.todayKey() });
        }
        D.saveState(state);
        renderModalContent();
        renderAll();
        toast(`已按需求生成「${cm.name}」方案 ✅`);
        return;
      }
    }

    // 无槽位生成器的职业模块（如嗓音久站护理、专注等）：保留规则化兜底，避免通用空话
    plan.userGoal = g;
    cm.goalInput = g;
    let conclusion = '';
    let newTasks = null;
    if (occ === 'teacher' && /课|备课|上课|课件|教学|讲/.test(g)) {
      conclusion = `按你的需求「${g}」：先定教学目标与重点，再准备课件/教案，课前检查设备并护嗓`;
      newTasks = [
        { title: '明确教学目标与重点', desc: '写下一节课学生要学会的 2~3 个重点', amountOrDuration: '10 分钟', tips: '围绕重点删繁就简', alternatives: ['参考往届教案快速调整'] },
        { title: '准备课件 / 教案与练习', desc: '按目标准备讲授内容、例题或课堂活动', amountOrDuration: '20~30 分钟', tips: '留出互动或练习时间', alternatives: ['先准备核心 15 分钟内容'] },
        { title: '检查教室设备与教具', desc: '提前 10 分钟到教室：投影/电脑/翻页笔/板书用品', amountOrDuration: '课前 10 分钟', tips: '带备用 U 盘或云端备份', alternatives: ['提前把课件同步到手机热点备用'] },
        { title: '课前护嗓与状态准备', desc: '喝几口温水，做 3 次深呼吸，放慢语速进课堂', amountOrDuration: '5 分钟', tips: '课间也记得补水', alternatives: ['用扩音器减轻嗓音负担'] },
      ];
    } else if (occ === 'teacher' && /嗓|站|累|腿|肩|健康/.test(g)) {
      conclusion = `按你的需求「${g}」：课间喝温水护嗓 + 踝泵伸展缓解久站，别硬扛`;
    } else if (occ === 'lawyer' && /案件|期限|截止|证据|开庭/.test(g)) {
      conclusion = `按你的需求「${g}」：先核对最紧急的期限，再检查对应证据与文书材料`;
    } else if ((occ === 'researcher' || occ === 'student') && /论文|文献|读|笔记|摘要/.test(g)) {
      conclusion = `按你的需求「${g}」：先定关键词，再读 1 篇摘要并记 3 条笔记`;
    } else if ((occ === 'office' || occ === 'freelance' || occ === 'researcher' || occ === 'student') && /专注|拖延|效率|写不进去/.test(g)) {
      conclusion = `按你的需求「${g}」：手机拿远，先做一个 25 分钟专注块，只做一件事`;
    } else {
      const firstTask = (Array.isArray(plan.tasks) && plan.tasks[0] && plan.tasks[0].title) || cm.name;
      conclusion = `按你的需求「${g}」：结合「${cm.name}」，今天先完成「${firstTask}」，做完在下方记录一句感受`;
    }
    if (conclusion) {
      plan.conclusion = conclusion;
      plan.cardConclusion = conclusion;
      plan.reasons = [
        `你提到「${g}」，已按「${plan.category || cm.name}」方向更新推荐方案`,
        ...(Array.isArray(plan.reasons) ? plan.reasons.slice(1) : []),
      ];
      if (plan.reasons.length < 2) plan.reasons.push('方案已结合你的职业特点调整，可随时继续修改目标');
      if (newTasks) {
        plan.tasks = newTasks.map(t => Object.assign({ desc: '', tips: '', alternatives: [] }, t));
        plan.dailyTips = plan.tasks.map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.tips || t.desc }));
      }
      plan.updatedAt = new Date().toISOString();
      D.saveState(state);
      renderModalContent();
      renderAll();
      toast(`已按你的需求更新「${cm.name}」方案 ✅`);
    }
  }

  /* 检索类模块：可选的 AI 摘要（用户点击才调用一次，结果缓存并标注时间/核验提示；失败保留本地） */
  async function generateLookupSummaryWithAI(cm) {
    const cfg = state.aiConfig || {};
    if (!cfg.apiKey) { toast('未配置 API Key，可继续使用本地关键词与官方检索入口'); return; }
    const plan = ensureCustomPlan(cm);
    if (!plan.lookup) return;
    const inp = document.getElementById('custom-lookup-keyword');
    const kw = ((inp && inp.value) || cm.lookupKeyword || '').trim();
    if (!kw) { toast('先输入检索关键词再生成摘要'); return; }
    toast('正在生成今日摘要…');
    try {
      const endpoint = String(cfg.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '') + '/chat/completions';
      const prompt = `模块：${cm.name}；用户检索关键词：${kw}。请基于你的已有知识生成一份简明的「今日检索/阅读摘要」：列出 3~5 个可检索的方向或关键词组合、各自的阅读/检索建议与注意事项。严禁编造具体论文标题、作者、法条编号或现行条文；不确定的内容明确标注「待核验」。只返回纯文本，不要 markdown 代码块。`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
        body: JSON.stringify({ model: cfg.model || 'deepseek-chat', messages: [{ role: 'user', content: prompt }], temperature: 0.4 }),
      });
      if (!res.ok) throw new Error('接口失败');
      const json = await res.json();
      const text = ((json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || '').trim();
      if (!text) throw new Error('空响应');
      const now = new Date();
      const at = `${D.todayKey()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      cm.lookupKeyword = kw;
      if (!Array.isArray(cm.lookupKeywords)) cm.lookupKeywords = [];
      if (!cm.lookupKeywords.some(x => (typeof x === 'string' ? x : x.text) === kw)) cm.lookupKeywords.unshift({ text: kw, at });
      cm.lookupSummary = { text, engine: cfg.model || 'DeepSeek', at, keyword: kw };
      D.saveState(state);
      if (activeModal && activeModal.startsWith('custom:')) renderModalContent();
      renderAll();
      toast('已更新今日摘要（请以官方来源核验）');
    } catch (err) {
      toast('生成摘要失败，已保留本地关键词与官方检索入口');
    }
  }

  function renderCustomModuleCard(cm, idx) {
    const today = D.todayKey();
    const plan = ensureCustomPlan(cm);
    const st = customModuleStats(cm, plan, today);
    const rec = cm.records[today];
    const allDone = st.tasks.length > 0 && st.doneToday >= st.tasks.length;
    const done = allDone || !!(cm.checkIns && cm.checkIns[today]);
    const nextTask = st.tasks.find((_, i) => !(((cm.taskDone && cm.taskDone[today]) || {})[i]));
    const subtitle = (st.doneToday > 0 || rec)
      ? `今日已完成 ${st.doneToday}/${st.tasks.length}${rec ? ' · 已记录' : ''}`
      : (plan.subtitle || plan.cardReason || '自定义模块');
    const bottomLine = nextTask
      ? `下一项：${nextTask.title}${nextTask.amountOrDuration ? ' · ' + nextTask.amountOrDuration : ''}`
      : (rec ? ('今天：' + rec.text) : plan.conclusion);
    return `
      <article class="glass-card interactive module-card span-6 stagger-item" style="--i:${7 + idx};" data-open-modal="custom:${cm.id}">
        <div class="card-header">
          ${iconChipHtml(cm.icon || plan.icon || 'star', cm.color || plan.color || '#0E7490')}
          <div class="card-title-group">
            <div class="card-title">${esc(cm.name)}</div>
            <div class="card-subtitle">${esc(subtitle)}</div>
          </div>
          <button type="button" class="glass-btn ${done ? 'done-pill' : 'accent'}" data-toggle-custom="${cm.id}" onclick="event.stopPropagation()">${done ? '✓ 已完成' : '打卡'}</button>
        </div>
        <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.55;margin-top:6px;">
          <div style="font-weight:650;">${esc(plan.conclusion || '')}</div>
          <div style="margin-top:3px;color:var(--text-tertiary);">${esc(bottomLine)}</div>
        </div>
      </article>
    `;
  }

  /* ---------- 小智 AI 页面 ---------- */
  function renderAiPage() {
    const el = $('#view-ai');
    const cfg = state.aiConfig;
    const digest = D.buildContextDigest(state);

    el.innerHTML = `
      <div class="ai-layout">
        <aside class="glass-card ai-side stagger-item" style="--i:0;">
          <div class="card-header">
            ${iconChipHtml('star', '#6B57D6')}
            <div class="card-title-group">
              <div class="card-title">${esc(cfg.assistantName)} · ${cfg.mode === 'local' ? '纯本地模式' : '云端模型'}</div>
              <div class="card-subtitle">${cfg.mode === 'local' ? '不联网 · 零费用 · 不编造' : esc(cfg.model)}</div>
            </div>
          </div>

          <details class="detail-section ai-context-details">
            <summary>小智当前可见的今日上下文（点开查看）</summary>
            <pre style="margin:0;white-space:pre-wrap;font-size:11.5px;line-height:1.55;color:var(--text-secondary);font-family:inherit;">${esc(digest)}</pre>
          </details>

          <div class="ai-quick-prompts">
            <span class="ai-quick-title">常用提问：</span>
            ${['我昨晚睡得怎么样？', '今天还有哪些待办和课程？'].map(q => `
              <button type="button" class="mini-chip-btn ai-quick-btn" data-ai-prompt="${esc(q)}">${esc(q)}</button>
            `).join('')}
            <button type="button" class="mini-chip-btn ai-quick-btn" data-ai-prompt="把字体调大">把字体调大（会先确认）</button>
          </div>

          <button type="button" class="glass-btn" data-action="go-settings">配置云端 Key 与隐私开关 ›</button>
        </aside>

        <div class="glass-card ai-chat-card stagger-item" style="--i:1;">
          <div class="ai-chat-head">
            <div>
              <div style="font-size:15px;font-weight:750;">与 ${esc(cfg.assistantName)} 对话</div>
              <div style="font-size:11.5px;color:var(--text-tertiary);">回答会标明信息来源：你的数据 / 本地常识 / 建议就医</div>
            </div>
            <button type="button" class="mini-chip-btn" data-action="clear-ai">清空记录</button>
          </div>

          <div class="ai-messages" id="ai-messages-box">
            ${state.aiMessages.map(msg => `
              <div class="msg-row ${msg.role}">
                ${msg.badge ? `<span class="msg-badge ${msg.emergency ? 'emergency' : ''}">${esc(msg.badge)}</span>` : ''}
                <div class="msg-bubble">${esc(msg.content)}</div>
              </div>
              ${msg.role === 'assistant' && msg.aiSetting && typeof window.__wrAiSettingCardHtml === 'function' ? `<div class="msg-row assistant ai-setting-msg-row">${window.__wrAiSettingCardHtml(msg)}</div>` : ''}
            `).join('')}
          </div>

          <form class="ai-input-bar" id="ai-chat-form">
            <input type="text" class="glass-input" id="ai-chat-input" value="${esc(aiDraft)}" placeholder="问我今天安排、作息建议，或任何生活问题…" autocomplete="off" />
            <button type="submit" class="glass-btn accent" style="flex-shrink:0;padding:10px 18px;">发送</button>
          </form>
        </div>
      </div>
    `;

    const box = $('#ai-messages-box');
    if (box) box.scrollTop = box.scrollHeight;
  }

  async function sendAiMessage(text) {
    const q = (text || '').trim();
    if (!q) return { ok: false, error: 'empty' };
    state.aiMessages.push({
      id: 'u_' + Date.now(),
      role: 'user',
      content: q,
      createdAt: new Date().toISOString(),
    });
    commit();

    const cfg = state.aiConfig;
    let reply;
    let fallback = false;
    if (cfg.mode === 'cloud' && cfg.apiKey.trim()) {
      try {
        const endpoint = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
        const sysPrompt = `你是个人智慧平台的生活助手「${cfg.assistantName}」，回答简洁温暖、可照做。` +
          (cfg.includeContext ? `\n用户今日本地生活摘要：\n${D.buildContextDigest(state)}` : '');
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey.trim()}` },
          body: JSON.stringify({
            model: cfg.model || 'deepseek-chat',
            temperature: 0.7,
            max_tokens: 700,
            messages: [
              { role: 'system', content: sysPrompt },
              ...state.aiMessages.slice(-8).map(m => ({ role: m.role, content: m.content })),
            ],
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const content = json.choices?.[0]?.message?.content?.trim() || '云端模型未返回有效内容';
        reply = { badge: `云端 · ${cfg.model}`, text: content };
      } catch (err) {
        const localFallback = D.answerLocalBrain(q, state);
        fallback = true;
        reply = {
          badge: `云端失败已转本地`,
          text: `云端请求出错（${err.message}），已为你切换本地引擎：\n\n${localFallback.text}`,
        };
      }
    } else {
      reply = D.answerLocalBrain(q, state);
    }

    state.aiMessages.push({
      id: 'a_' + Date.now(),
      role: 'assistant',
      badge: reply.badge,
      emergency: !!reply.emergency,
      content: reply.text,
      createdAt: new Date().toISOString(),
    });
    commit();
    return { ok: true, fallback: fallback };
  }

  /* ---------- 模块管理页 ---------- */
  function renderModulesPage() {
    const el = $('#view-modules');
    const ordered = state.moduleOrder.map(id => D.MODULE_REGISTRY.find(m => m.id === id)).filter(Boolean);

    el.innerHTML = `
      <div class="page-title-block">
        <h1>模块管理</h1>
        <p>关闭模块只会把它从「今天」首页隐藏，所有历史数据都会安全保留。</p>
      </div>

      <div class="section-heading" style="margin-bottom:10px;">
        <span>内置模块 (${ordered.filter(m => state.enabledModules[m.id]).length} / ${ordered.length} 已启用)</span>
      </div>
      <div class="glass-card setting-list stagger-item" style="--i:0;margin-bottom:22px;">
        ${ordered.map(m => {
          const on = !!state.enabledModules[m.id];
          return `
            <div class="setting-row">
              ${iconChipHtml(m.icon, m.color)}
              <div class="setting-text">
                <div class="setting-title">${esc(m.name)}</div>
                <div class="setting-sub">${m.group === 'health' ? '健康分组' : '日常分组'} · ${on ? '已在首页显示' : '已关闭'}</div>
              </div>
              <button type="button" class="order-btn" data-move-module="${m.id}" data-dir="-1" title="上移">↑</button>
              <button type="button" class="order-btn" data-move-module="${m.id}" data-dir="1" title="下移">↓</button>
              <button type="button" class="glass-switch ${on ? 'on' : ''}" data-toggle-module="${m.id}" aria-label="开关${esc(m.name)}"></button>
            </div>
          `;
        }).join('')}
      </div>

      <div class="section-heading" style="justify-content:space-between;margin-bottom:10px;">
        <span>自定义打卡模块</span>
        <button type="button" class="mini-chip-btn primary" data-action="new-custom-module">+ 新建自定义模块</button>
      </div>
      <div class="glass-card setting-list stagger-item" style="--i:1;">
        ${visibleCustomModules().length === 0
          ? '<div class="setting-row"><div class="setting-sub">还没有自定义模块，点右上角「+ 新建」可追踪喝水、背单词、冥想等任何习惯。</div></div>'
          : visibleCustomModules().map(cm => {
              const today = D.todayKey();
              const done = !!(cm.checkIns && cm.checkIns[today]);
              const last14 = Array.from({ length: 14 }, (_, k) => D.addDaysKey(k - 13));
              return `
                <div class="setting-row clickable" data-open-modal="custom:${cm.id}">
                  ${iconChipHtml(cm.icon || 'star', cm.color || '#0E7490')}
                  <div class="setting-text">
                    <div class="setting-title">${esc(cm.name)}</div>
                    <div class="heatmap-row" style="margin-top:6px;">
                      ${last14.map(dk => `<span class="heat-cell ${cm.checkIns?.[dk] ? 'on' : ''}" title="${dk}"></span>`).join('')}
                    </div>
                  </div>
                  <button type="button" class="glass-btn ${done ? 'done-pill' : 'accent'}" data-toggle-custom="${cm.id}" onclick="event.stopPropagation()">${done ? '✓ 已打卡' : '打卡'}</button>
                </div>
              `;
            }).join('')
        }
      </div>
    `;
  }

  /* ---------- 我的 / 设置页 ---------- */
  function renderSettingsPage() {
    const el = $('#view-settings');
    const cfg = state.aiConfig;

    el.innerHTML = `
      <div class="page-title-block">
        <h1>我的</h1>
        <p>数据只存在这台设备的浏览器本地。想换设备或防丢，随时导出一份加密备份带走。</p>
      </div>
      <div id="wr-appearance-mount"></div>

      <div class="section-heading" style="margin-bottom:10px;">职业与默认模块</div>
      <div class="glass-card setting-list stagger-item" style="--i:0;margin-bottom:18px;">
        <div class="setting-row" style="align-items:flex-start;">
          ${iconChipHtml(D.getOccupationPreset(state.occupationId).icon, D.getOccupationPreset(state.occupationId).color)}
          <div class="setting-text" style="flex:1;">
            <div class="setting-title">当前职业 · ${esc(D.getOccupationPreset(state.occupationId).name)}</div>
            <div class="setting-sub">切换后首页模块顺序与默认卡片立即更新，可随时更改，历史记录都会保留</div>
            <div class="occupation-grid" style="margin-top:10px;">
              ${D.OCCUPATION_PRESETS.map(o => `
                <button type="button" class="occupation-card ${(state.occupationId || 'office') === o.id ? 'active' : ''}" data-set-occupation="${o.id}">
                  ${iconChipHtml(o.icon, o.color)}
                  <div><div style="font-weight:750;font-size:13px;">${esc(o.name)}</div><div style="font-size:11px;color:var(--text-secondary);margin-top:2px;line-height:1.45;">${esc(o.desc)}</div></div>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      </div>

      <div class="section-heading" style="margin-bottom:10px;">偏好与助手</div>
      <div class="glass-card setting-list stagger-item" style="--i:0;margin-bottom:18px;">
        <div class="setting-row clickable" data-action="edit-name">
          ${iconChipHtml('star', '#6B57D6')}
          <div class="setting-text">
            <div class="setting-title">首页称呼</div>
            <div class="setting-sub">当前显示：${esc(state.userName)}</div>
          </div>
          <span class="soft-tag">修改</span>
        </div>
        <div class="setting-row clickable" data-action="toggle-home-review-entry" id="wr-setting-home-review">
          ${iconChipHtml('note', '#6B57D6')}
          <div class="setting-text">
            <div class="setting-title">首页回顾入口</div>
            <div class="setting-sub">${homeReviewEntryEnabled() ? '已开启：今天有事项且复盘还没归档时，首页会多一条「今天还没复盘」短入口' : '已关闭：仍可随时从底部「回顾」进入'}</div>
          </div>
          <button type="button" class="glass-switch ${homeReviewEntryEnabled() ? 'on' : ''}" aria-label="开关首页回顾入口" aria-pressed="${homeReviewEntryEnabled() ? 'true' : 'false'}"></button>
        </div>
        <div class="setting-row clickable" data-action="toggle-home-continue" id="wr-setting-home-continue">
          ${iconChipHtml('note', '#6B57D6')}
          <div class="setting-text">
            <div class="setting-title">首页续接入口</div>
            <div class="setting-sub">${homeContinueEnabled() ? '已开启：今天页最多显示一条仍可继续的真实记录（暂停的专注或未完成待办）' : '已关闭：今天页不再显示续接入口，可随时在这里重新开启'}</div>
          </div>
          <button type="button" class="glass-switch ${homeContinueEnabled() ? 'on' : ''}" aria-label="开关首页续接入口" aria-pressed="${homeContinueEnabled() ? 'true' : 'false'}"></button>
        </div>
        <div class="setting-row" style="align-items:flex-start;">
          ${iconChipHtml('fitness', '#6B9B6E')}
          <div class="setting-text" style="flex:1;">
            <div class="setting-title">性别</div>
            <div class="setting-sub">影响健身 / 运动的推荐侧重与建议（当前：${(state.gender || 'female') === 'male' ? '男' : '女'}）</div>
            <div class="pill-row" style="margin-top:8px;">
              ${D.GENDER_OPTIONS.map(gd => `<button type="button" class="filter-pill ${(state.gender || 'female') === gd.key ? 'active' : ''}" data-set-gender="${gd.key}">${gd.label}</button>`).join('')}
            </div>
          </div>
        </div>
        <div class="setting-row" style="align-items:flex-start;">
          ${iconChipHtml('sleep', '#0E7490')}
          <div class="setting-text" style="flex:1;">
            <div class="setting-title">视觉主题</div>
            <div class="setting-sub">选一套你喜欢的配色，随时可换</div>
            <div class="theme-swatches" style="margin-top:10px;">
              ${D.THEME_OPTIONS.map(t => `
                <button type="button" class="theme-swatch ${state.theme === t.key ? 'active' : ''}" data-set-theme="${t.key}" title="${t.label} · ${t.desc}">
                  <span class="theme-swatch-dot" style="background:${t.color};"></span>
                  <span class="theme-swatch-label">${t.label}</span>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="setting-row clickable" data-action="toggle-notify">
          ${iconChipHtml('pill', '#B56B66')}
          <div class="setting-text">
            <div class="setting-title">浏览器桌面系统提醒</div>
            <div class="setting-sub">${state.notificationsEnabled ? '已授权 · 专注结束或重要节点弹出系统通知' : '点击申请系统通知权限'}</div>
          </div>
          <button type="button" class="glass-switch ${state.notificationsEnabled ? 'on' : ''}"></button>
        </div>
        <div class="setting-row clickable" data-open-modal="ai-settings">
          ${iconChipHtml('sun', '#0E7490')}
          <div class="setting-text">
            <div class="setting-title">AI 助手「${esc(cfg.assistantName)}」设置</div>
            <div class="setting-sub">${cfg.mode === 'local' ? '纯本地常识库（不联网）' : `云端模式 · ${esc(cfg.model)}`} · 生理期共享：${cfg.includePeriod ? '开' : '关'}</div>
          </div>
          <span class="soft-tag">配置 ›</span>
        </div>
      </div>

      <div id="wr-smart-reminder-mount"></div>

      <div class="section-heading" style="margin-bottom:10px;">帮助与反馈</div>
      <div class="glass-card setting-list stagger-item" style="--i:1;margin-bottom:18px;">
        <div class="setting-row clickable" data-action="open-guide" id="wr-setting-guide">
          ${iconChipHtml('game', '#8A6BA8')}
          <div class="setting-text">
            <div class="setting-title">新手引导</div>
            <div class="setting-sub">重看四步试玩：记一笔、小智确认、找模块、回顾记录（约 30 秒，不影响现有数据）</div>
          </div>
          <span class="soft-tag">重看 ›</span>
        </div>
        <div class="setting-row clickable" data-action="open-feedback" id="wr-setting-feedback">
          ${iconChipHtml('note', '#4A78C2')}
          <div class="setting-text">
            <div class="setting-title">反馈与建议</div>
            <div class="setting-sub">报告问题或提出建议，直接发送给开发者</div>
          </div>
          <span class="soft-tag">去反馈 ›</span>
        </div>
      </div>

      <div class="section-heading" style="margin-bottom:10px;">数据备份与恢复</div>
      <div class="glass-card setting-list stagger-item" style="--i:1;margin-bottom:18px;">
        <div class="setting-row clickable" data-open-modal="export-backup">
          ${iconChipHtml('check', '#4A78C2')}
          <div class="setting-text">
            <div class="setting-title">导出备份文件</div>
            <div class="setting-sub">支持 PBKDF2 + AES-GCM 高强度口令加密导出，也可导明文 JSON</div>
          </div>
          <span class="soft-tag">导出 ›</span>
        </div>
        <div class="setting-row clickable" data-action="trigger-import">
          ${iconChipHtml('note', '#C77B3F')}
          <div class="setting-text">
            <div class="setting-title">从备份文件恢复</div>
            <div class="setting-sub">支持 .wplat 加密包或 .json 明文包（会覆盖当前本地数据）</div>
          </div>
          <span class="soft-tag">选择文件</span>
        </div>
        <div class="setting-row clickable" data-open-modal="demo-options">
          ${iconChipHtml('game', '#8A6BA8')}
          <div class="setting-text">
            <div class="setting-title">演示数据与重置</div>
            <div class="setting-sub">一键恢复完整演示数据，或清空全部记录从零开始</div>
          </div>
          <span class="soft-tag">管理 ›</span>
        </div>
      </div>

      <div class="glass-card stagger-item" style="--i:2;padding:18px 20px;">
        <div style="font-size:14px;font-weight:700;margin-bottom:6px;">关于备份加密与隐私边界</div>
        <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.6;">
          • 你的睡眠、服药、生理期与备忘数据仅存储在当前浏览器 <code>localStorage</code> 中，不经过任何第三方中转服务器。<br/>
          • 使用加密备份时，口令只用于本地衍生 AES-GCM 密钥，<strong>平台不存口令，丢失后无法找回</strong>。<br/>
          • 云端大模型模式下，生理期数据默认<strong>不加入</strong>上下文，必须由你手动开启。
        </div>
      </div>
    `;
    try { if (typeof window.__wrMountSettingsExtras === 'function') window.__wrMountSettingsExtras(); } catch (_) {}
  }

  /* ---------- 模块详情抽屉 Modal ---------- */
  /* ---------- 跑步监测（GPS 定位 / 模拟演示） ---------- */
  function runFmtTime(sec) {
    const s0 = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s0 / 3600), m = Math.floor((s0 % 3600) / 60), s = s0 % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }
  function runFmtPace(secPerKm) {
    if (!secPerKm || !isFinite(secPerKm) || secPerKm <= 0) return "--'--\"";
    const total = Math.round(secPerKm);
    const m = Math.floor(total / 60), s = total % 60;
    return `${m}'${String(s).padStart(2, '0')}"`;
  }
  function runCalcPace() {
    return runTracker.distanceM > 20 ? runTracker.elapsedSec / (runTracker.distanceM / 1000) : 0;
  }
  function runCurrentPace() {
    const pts = runTracker.points;
    if (pts.length < 2) return 0;
    const last = pts[pts.length - 1];
    let ref = pts[0];
    for (let i = pts.length - 1; i >= 0; i--) {
      if (last.t - pts[i].t >= 8000) { ref = pts[i]; break; }
    }
    const dt = (last.t - ref.t) / 1000;
    const dist = D.haversineMeters(ref.lat, ref.lng, last.lat, last.lng);
    if (dt < 2 || dist < 2) return 0;
    return dt / (dist / 1000);
  }
  function getRunSnapshot() {
    if (runTracker.active) {
      return {
        date: D.todayKey(),
        durationSec: runTracker.elapsedSec,
        distanceM: runTracker.distanceM,
        paceSecPerKm: runCalcPace(),
        points: runTracker.points,
      };
    }
    const runs = (state.sports && state.sports.runs) || [];
    if (runTracker.viewRunId) {
      const found = runs.find(r => r.id === runTracker.viewRunId);
      if (found) return found;
    }
    return runs[0] || null;
  }

  /* 生成可分享的跑步海报（Canvas → PNG） */
  function drawRunPosterCanvas(snap, targetCanvas, progress = 1) {
    const c = targetCanvas || document.createElement('canvas');
    c.width = 720; c.height = 1080;
    const ctx = c.getContext('2d');
    const pt = Math.max(0, Math.min(1, Number(progress) || 0));
    const W = 720, H = 1080;
    const FONT = "'PingFang SC','Microsoft YaHei UI','Microsoft YaHei',sans-serif";
    const rr = (x, y, w, h, r) => {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
    };
    // 背景渐变 + 光斑
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#eef6ff'); g.addColorStop(0.55, '#f6f1ff'); g.addColorStop(1, '#e6f7ee');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const blob = (x, y, r, color) => {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, color); rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    };
    blob(90, 80, 230, 'rgba(224,101,58,0.16)');
    blob(640, 430, 250, 'rgba(56,189,248,0.16)');
    blob(140, 1000, 240, 'rgba(16,185,129,0.14)');
    // 白色卡片
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2;
    rr(34, 34, W - 68, H - 68, 34); ctx.fill(); ctx.stroke();

    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#E0653A';
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText('🏃 跑步记录', 72, 108);
    ctx.fillStyle = '#111827';
    ctx.font = `800 30px ${FONT}`;
    ctx.fillText(String(snap.date || D.todayKey()), 72, 152);
    ctx.fillStyle = '#6b7280';
    ctx.font = `500 20px ${FONT}`;
    ctx.fillText('个人智慧平台 · 跑步监测', W - 72 - ctx.measureText('个人智慧平台 · 跑步监测').width, 112);

    // 距离大数字
    const km = ((snap.distanceM || 0) * pt / 1000).toFixed(2);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#E0653A';
    ctx.font = `800 136px ${FONT}`;
    const kmW = ctx.measureText(km).width;
    ctx.fillText(km, W / 2 - 26, 368);
    ctx.fillStyle = '#374151';
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText('km', W / 2 + kmW / 2 - 4, 368);
    ctx.font = `500 22px ${FONT}`;
    ctx.fillStyle = '#6b7280';
    ctx.fillText('总里程', W / 2, 404);

    // 三个统计卡片
    const estKcal = Math.round((snap.distanceM || 0) / 1000 * 60 * pt);
    const stats = [
      { label: '用时', value: runFmtTime((snap.durationSec || 0) * pt) },
      { label: '平均配速', value: pt < 0.35 ? "--'--\"" : runFmtPace(snap.paceSecPerKm || 0) + '/km' },
      { label: '消耗', value: estKcal + ' 千卡' },
    ];
    const bw = (W - 144 - 32) / 3;
    stats.forEach((s, i) => {
      const bx = 72 + i * (bw + 16), by = 440, bh = 108;
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 1.5;
      rr(bx, by, bw, bh, 22); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#6b7280';
      ctx.font = `600 20px ${FONT}`;
      ctx.fillText(s.label, bx + bw / 2, by + 40);
      ctx.fillStyle = '#111827';
      ctx.font = `800 ${s.value.length > 9 ? 24 : 30}px ${FONT}`;
      ctx.fillText(s.value, bx + bw / 2, by + 82);
    });

    // 路线图区域
    const mx = 72, my = 590, mw = W - 144, mh = 360;
    ctx.fillStyle = 'rgba(255,255,255,0.66)';
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.5;
    rr(mx, my, mw, mh, 24); ctx.fill(); ctx.stroke();
    ctx.save();
    rr(mx, my, mw, mh, 24); ctx.clip();
    ctx.strokeStyle = 'rgba(100,116,139,0.12)';
    ctx.lineWidth = 1;
    for (let x = mx; x <= mx + mw; x += 40) { ctx.beginPath(); ctx.moveTo(x, my); ctx.lineTo(x, my + mh); ctx.stroke(); }
    for (let y = my; y <= my + mh; y += 40) { ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(mx + mw, y); ctx.stroke(); }
    const pts = snap.points || [];
    if (pts.length >= 2) {
      let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
      for (const p of pts) {
        minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
        minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng);
      }
      const pad = 46;
      const latRange = Math.max(maxLat - minLat, 1e-5);
      const lngRange = Math.max(maxLng - minLng, 1e-5);
      const scale = Math.min((mw - pad * 2) / lngRange, (mh - pad * 2) / latRange);
      const cx = (minLng + maxLng) / 2, cy = (minLat + maxLat) / 2;
      const tx = p => mx + mw / 2 + (p.lng - cx) * scale;
      const ty = p => my + mh / 2 - (p.lat - cy) * scale;
      const N = pts.length;
      const cum = [0];
      for (let i = 1; i < N; i++) cum.push(cum[i - 1] + D.haversineMeters(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng));
      const totalLen = cum[N - 1] || 1;
      const targetLen = totalLen * pt;
      ctx.strokeStyle = '#E0653A';
      ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx(pts[0]), ty(pts[0]));
      let tip = pts[0];
      for (let i = 1; i < N; i++) {
        if (cum[i] <= targetLen) { ctx.lineTo(tx(pts[i]), ty(pts[i])); tip = pts[i]; }
        else {
          const seg = (cum[i] - cum[i - 1]) || 1;
          const f = Math.max(0, Math.min(1, (targetLen - cum[i - 1]) / seg));
          const lp = { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * f, lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * f };
          ctx.lineTo(tx(lp), ty(lp)); tip = lp; break;
        }
      }
      ctx.stroke();
      const s = pts[0], e = pts[N - 1];
      ctx.fillStyle = '#10b981'; ctx.beginPath(); ctx.arc(tx(s), ty(s), 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pt >= 0.999 ? '#ef4444' : '#E0653A';
      ctx.beginPath(); ctx.arc(tx(tip), ty(tip), 8, 0, Math.PI * 2); ctx.fill();
      ctx.font = `700 16px ${FONT}`;
      ctx.fillStyle = '#047857'; ctx.fillText('起', tx(s), ty(s) + 28);
      if (pt >= 0.999) { ctx.fillStyle = '#b91c1c'; ctx.fillText('终', tx(e), ty(e) + 28); }
    } else {
      ctx.fillStyle = '#9ca3af'; ctx.font = `500 22px ${FONT}`;
      ctx.fillText('暂无轨迹数据', mx + mw / 2, my + mh / 2);
    }
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6b7280'; ctx.font = `600 20px ${FONT}`;
    ctx.fillText('路线轨迹', mx + 20, my + mh - 16);

    // 底部
    ctx.textAlign = 'center';
    ctx.fillStyle = '#374151'; ctx.font = `700 26px ${FONT}`;
    ctx.fillText('每一步都算数，继续加油！', W / 2, 1012);
    ctx.fillStyle = '#9ca3af'; ctx.font = `500 20px ${FONT}`;
    ctx.fillText('个人智慧平台 · 跑步监测', W / 2, 1048);
    return c;
  }

  let runPosterRaf = null;
  function cancelRunPosterAnim() { if (runPosterRaf) cancelAnimationFrame(runPosterRaf); runPosterRaf = null; }
  function animateRunPosterPreview() {
    cancelRunPosterAnim();
    const cvs = document.getElementById('run-poster-canvas');
    if (!cvs) return;
    const snap = getRunSnapshot() || { date: D.todayKey(), durationSec: 0, distanceM: 0, paceSecPerKm: 0, points: [] };
    const start = performance.now();
    const dur = 1150;
    const tick = (now) => {
      if (!document.getElementById('run-poster-canvas')) { runPosterRaf = null; return; }
      const tt = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - tt, 3);
      drawRunPosterCanvas(snap, cvs, e);
      if (tt < 1) runPosterRaf = requestAnimationFrame(tick); else runPosterRaf = null;
    };
    runPosterRaf = requestAnimationFrame(tick);
  }

  function runPosterBlob(snap) {
    return new Promise((resolve) => {
      const cvs = drawRunPosterCanvas(snap);
      if (cvs.toBlob) cvs.toBlob(b => resolve(b), 'image/png');
      else resolve(null);
    });
  }

  function downloadRunPoster(snap) {
    const cvs = drawRunPosterCanvas(snap);
    try {
      const a = document.createElement('a');
      a.href = cvs.toDataURL('image/png');
      a.download = `跑步记录-${snap.date || D.todayKey()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('跑步海报已保存为图片，可在相册/下载中查看');
    } catch (_) {
      toast('海报生成失败');
    }
  }

  async function shareRunPoster(snap) {
    try {
      const blob = await runPosterBlob(snap);
      if (blob) {
        const file = new File([blob], `跑步记录-${snap.date || D.todayKey()}.png`, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: '我的跑步记录', text: `跑了 ${((snap.distanceM || 0) / 1000).toFixed(2)} km，配速 ${runFmtPace(snap.paceSecPerKm || 0)}/km` });
          return;
        }
      }
    } catch (_) { /* 用户取消或环境不支持，走下载 */ }
    downloadRunPoster(snap);
    toast('当前浏览器不支持直接分享，已为你保存图片，可发给朋友');
  }

  function routeMapSvg(points) {
    const W = 520, H = 240, pad = 30;
    const pts = points || [];
    if (pts.length < 2) {
      return `<div class="map-empty">🗺 开始跑步后，路线轨迹会画在这里</div>`;
    }
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const p of pts) {
      minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
      minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng);
    }
    const latRange = Math.max(maxLat - minLat, 1e-5);
    const lngRange = Math.max(maxLng - minLng, 1e-5);
    const scale = Math.min((W - pad * 2) / lngRange, (H - pad * 2) / latRange);
    const cx = (minLng + maxLng) / 2, cy = (minLat + maxLat) / 2;
    const tx = (p) => (W / 2 + (p.lng - cx) * scale).toFixed(1);
    const ty = (p) => (H / 2 - (p.lat - cy) * scale).toFixed(1);
    const poly = pts.map(p => `${tx(p)},${ty(p)}`).join(' ');
    const s = pts[0], e = pts[pts.length - 1];
    return `<svg viewBox="0 0 ${W} ${H}" class="run-map-svg" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="runmapbg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#dbeafe" stop-opacity="0.6"/>
          <stop offset="1" stop-color="#dcfce7" stop-opacity="0.6"/>
        </linearGradient>
        <pattern id="runmapgrid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M 40 0 L 0 0 0 40" fill="none" stroke="currentColor" stroke-opacity="0.1" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="${W}" height="${H}" rx="16" fill="url(#runmapbg)"/>
      <rect width="${W}" height="${H}" rx="16" fill="url(#runmapgrid)"/>
      <text x="${W - 16}" y="24" text-anchor="end" font-size="12" fill="currentColor" opacity="0.55" font-weight="700">N ↑</text>
      <polyline points="${poly}" fill="none" stroke="#E0653A" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>
      <circle cx="${tx(s)}" cy="${ty(s)}" r="6" fill="#10b981" stroke="#fff" stroke-width="1.5"/>
      <circle cx="${tx(e)}" cy="${ty(e)}" r="6" fill="#ef4444" stroke="#fff" stroke-width="1.5"/>
      <text x="${tx(s)}" y="${Number(ty(s)) + 18}" text-anchor="middle" font-size="10" fill="#047857">起</text>
      <text x="${tx(e)}" y="${Number(ty(e)) + 18}" text-anchor="middle" font-size="10" fill="#b91c1c">终</text>
    </svg>`;
  }
  function runUpdateLive() {
    if (activeModal !== 'run') return;
    const setText = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setText('run-time', runFmtTime(runTracker.elapsedSec));
    setText('run-dist', (runTracker.distanceM / 1000).toFixed(2));
    setText('run-pace', runFmtPace(runCalcPace()));
    setText('run-curpace', runFmtPace(runCurrentPace()));
    const mapEl = document.getElementById('run-map');
    if (mapEl) mapEl.innerHTML = routeMapSvg(runTracker.points);
  }
  function stopRunTimers() {
    if (runTracker.timer) { clearInterval(runTracker.timer); runTracker.timer = null; }
    if (runTracker.watchId != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(runTracker.watchId);
      runTracker.watchId = null;
    }
  }
  function runAddPoint(lat, lng) {
    const pts = runTracker.points;
    if (pts.length) {
      const prev = pts[pts.length - 1];
      const d = D.haversineMeters(prev.lat, prev.lng, lat, lng);
      if (d < 1.2) return; // 过滤定位抖动
      runTracker.distanceM += d;
    }
    pts.push({ lat, lng, t: Date.now() });
    runUpdateLive();
  }
  function startRun(simulated) {
    stopRunTimers();
    runTracker.active = true;
    runTracker.paused = false;
    runTracker.simulated = !!simulated;
    runTracker.points = [];
    runTracker.distanceM = 0;
    runTracker.elapsedSec = 0;
    runTracker.theta = 0;
    runTracker.viewRunId = null;
    // 模拟路线：围绕固定点的椭圆环线（约 1 km 一圈）
    const simCenter = { lat: 30.2590, lng: 120.1300, rLat: 0.0014, rLng: 0.0016 };
    const pushSimPoint = () => {
      runTracker.theta += 3.0 / 155; // 每秒约 3 米（配速约 5'33"/km）
      const th = runTracker.theta;
      const lat = simCenter.lat + simCenter.rLat * Math.sin(th) + 0.00007 * Math.sin(th * 3);
      const lng = simCenter.lng + simCenter.rLng * Math.cos(th) + 0.00009 * Math.cos(th * 2);
      runAddPoint(lat, lng);
    };
    if (simulated) pushSimPoint();
    if (!simulated) {
      if (!navigator.geolocation) {
        toast('当前浏览器不支持定位，可用「模拟跑步」体验');
      } else {
        runTracker.watchId = navigator.geolocation.watchPosition(
          (pos) => {
            if (!runTracker.active || runTracker.paused) return;
            runAddPoint(pos.coords.latitude, pos.coords.longitude);
          },
          (err) => { toast('定位失败：' + (err.message || '请允许定位权限')); },
          { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 }
        );
      }
    }
    runTracker.timer = setInterval(() => {
      if (!runTracker.active || runTracker.paused) return;
      runTracker.elapsedSec += 1;
      if (runTracker.simulated) pushSimPoint();
      runUpdateLive();
    }, 1000);
    renderModalContent();
    toast(simulated ? '模拟跑步开始（演示）' : '开始跑步，正在定位…');
  }
  function toggleRunPause() {
    if (!runTracker.active) return;
    runTracker.paused = !runTracker.paused;
    renderModalContent();
    toast(runTracker.paused ? '已暂停' : '继续跑步');
  }
  function finishRun() {
    if (!runTracker.active) return;
    runTracker.active = false;
    stopRunTimers();
    const distM = Math.round(runTracker.distanceM);
    const dur = Math.round(runTracker.elapsedSec);
    if (distM < 5 && runTracker.points.length < 2) {
      toast('距离太短，本次不保存');
      renderModalContent();
      return;
    }
    const pace = distM > 0 ? dur / (distM / 1000) : 0;
    const record = {
      id: 'run_' + Date.now(),
      date: D.todayKey(),
      startTs: runTracker.points[0] ? runTracker.points[0].t : Date.now() - dur * 1000,
      durationSec: dur,
      distanceM: distM,
      paceSecPerKm: Math.round(pace),
      points: runTracker.points.slice(-400),
    };
    state.sports = state.sports || { prefs: {}, logs: {}, runs: [] };
    state.sports.runs = state.sports.runs || [];
    state.sports.runs.unshift(record);
    state.sports.runs = state.sports.runs.slice(0, 20);
    const today = D.todayKey();
    state.sports.logs = state.sports.logs || {};
    state.sports.logs[today] = {
      activity: `跑步 ${(distM / 1000).toFixed(2)} km`,
      minutes: Math.max(1, Math.round(dur / 60)),
      note: `配速 ${runFmtPace(pace)}/km`,
    };
    runTracker.viewRunId = record.id;
    commit();
    if (activeModal === 'run') renderModalContent();
    toast(`已保存跑步记录：${(distM / 1000).toFixed(2)} km · 配速 ${runFmtPace(pace)}/km`);
  }

  let modalReturnFocus = null;
  let modalHistoryOwned = false;
  function openModal(type, trigger) {
    const wasActive = !!activeModal;
    // 记录打开前的触发元素（优先取调用方传入的触发节点，其次取当前焦点；不记录弹窗内部节点）
    try {
      const cand = trigger || document.activeElement;
      if (!activeModal && cand && cand !== document.body && typeof cand.focus === 'function' &&
          !(cand.closest && cand.closest('#modal-backdrop'))) {
        modalReturnFocus = cand;
      }
    } catch (_) {}
    activeModal = type;
    document.body.classList.add('modal-open');
    $('#modal-backdrop').classList.remove('hidden');
    if (!wasActive) {
      try {
        if (history.replaceState) history.replaceState(history.state || null, '', location.href);
        history.pushState({ wrModal: String(type) }, '', location.href);
        modalHistoryOwned = true;
      } catch (_) { modalHistoryOwned = false; }
    }
    try { var mbFresh = document.getElementById('modal-body'); if (mbFresh) mbFresh.dataset.wrFreshOpen = '1'; } catch (_) {}
    renderModalContent();
  }

  function closeModal(opts) {
    opts = opts || {};
    const closedModal = activeModal;
    activeModal = null;
    document.body.classList.remove('modal-open');
    $('#modal-backdrop').classList.add('hidden');
    if (!opts.fromPop && modalHistoryOwned && history.state && history.state.wrModal) {
      modalHistoryOwned = false;
      try { history.back(); } catch (_) {}
    } else {
      modalHistoryOwned = false;
    }
    cancelDailyPosterAnim();
    cancelRunPosterAnim();
    if (fitnessTimer.interval) {
      clearInterval(fitnessTimer.interval);
      fitnessTimer.interval = null;
      fitnessTimer.running = false;
    }
    // 关闭后把焦点还给触发元素（仅当焦点仍在页面根/弹窗内，避免抢走用户新的落点）
    const back = modalReturnFocus;
    modalReturnFocus = null;
    try {
      const ae = document.activeElement;
      const idle = !ae || ae === document.body || (ae.closest && ae.closest('#modal-backdrop'));
      if (back && back.isConnected && idle) {
        if (!back.matches('button, [href], input, select, textarea, summary, [tabindex]')) {
          back.setAttribute('tabindex', '-1');
        }
        back.focus({ preventScroll: true });
      }
    } catch (_) {}
    try { if (closedModal) document.dispatchEvent(new CustomEvent('wr:modal-closed', { detail: { modal: String(closedModal) } })); } catch (_) {}
  }
  window.addEventListener('popstate', function () {
    if (activeModal) {
      try { closeModal({ fromPop: true }); } catch (_) {}
    }
  });

  function renderModalContent() {
    if (!activeModal) return;
    cancelDailyPosterAnim();
    cancelRunPosterAnim();
    const titleWrap = $('#modal-title-wrap');
    const body = $('#modal-body');
    try { body.dataset.modalKind = String(activeModal || ''); } catch (_) {}
    const today = D.todayKey();

    if (activeModal === 'weather') {
      const w = state.weather || {};
      titleWrap.innerHTML = `${iconChipHtml('sun', '#5C93B8')}<div><div style="font-size:16px;font-weight:750;">天气详情</div><div style="font-size:12px;color:var(--text-secondary);">${esc(w.city || '未设置城市')} · 逐小时与未来日期</div></div>`;
      if (typeof window.__wrWeatherWorkbenchHtml === 'function') {
        body.innerHTML = window.__wrWeatherWorkbenchHtml(w, state);
        if (typeof window.__wrWeatherWorkbenchMount === 'function') {
          try { window.__wrWeatherWorkbenchMount(body, state); } catch (err) { console.error(err); }
        }
        return;
      }
      const wa = D.buildWeatherAdvice(w);
      body.innerHTML = `
        <div class="detail-section">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;">
            <h4 style="margin:0;">今日建议结论</h4>
            <button type="button" class="mini-chip-btn primary" data-action="sync-real-weather">📍 定位同步真实天气</button>
          </div>
          <div style="font-size:15px;font-weight:700;margin-bottom:8px;">${esc(wa.headline)}</div>
          <div class="weather-pills">
            <span class="soft-tag">${wa.sun}</span>
            ${w.aqi != null ? `<span class="soft-tag">空气质量 ${w.aqi}（${esc(w.aqiCategory || '')}）</span>` : ''}
          </div>
        </div>
        <form id="weather-edit-form" class="detail-section">
          <h4>手动更新所在城市或实况</h4>
          <div class="form-grid">
            <div><label class="field-label">城市</label><input class="glass-input" name="city" value="${esc(w.city || '')}" /></div>
            <div><label class="field-label">天气状况</label><input class="glass-input" name="condition" value="${esc(w.condition || '')}" /></div>
            <div><label class="field-label">当前气温 (°C)</label><input class="glass-input" type="number" name="temp" value="${w.temperature != null ? w.temperature : ''}" /></div>
            <div><label class="field-label">降水概率 (%)</label><input class="glass-input" type="number" name="precip" value="${w.precip != null ? w.precip : ''}" /></div>
          </div>
          <button type="submit" class="glass-btn accent" style="margin-top:12px;">保存实况并重算穿搭</button>
        </form>
      `;
      return;
    }

    if (activeModal === 'meals') {
      const log = state.meals.logs[today] || {};
      state.meals.prefs = state.meals.prefs || { goal: 'maintain', allergies: [], people: 1, ingredients: '', minutes: 30, feel: 'normal', sweetTooth: false };
      const prefs = state.meals.prefs;
      const rec = D.buildMealRecommendation(prefs, state);
      const plan = rec.plan;
      const mealSub = rec.mode === 'ingredients' ? '按你的食材推荐' : (plan ? plan.name : '食谱推荐');
      const entry = engineEnsureEntry('meals', { defaultDemand: prefs.demandText || '' });
      titleWrap.innerHTML = `${iconChipHtml('meal', '#C09358')}<div><div style="font-size:16px;font-weight:750;">吃饭 · 食谱与打卡</div><div style="font-size:12px;color:var(--text-secondary);">${esc(mealSub)}</div></div>`;
      body.innerHTML = `
        ${engineDemandCardHtml('meals', entry, { placeholder: ENGINE_PLACEHOLDER.meals })}
        ${entry ? enginePlanHtml('meals', entry, {}) : ''}
        <details class="detail-section custom-details">
          <summary>🎯 修改详细偏好（目标 / 忌口 / 现有食材 / 人数 / 时长）</summary>
          <div class="pref-group">
            <label class="field-label">目标</label>
            <div class="pill-row">${D.MEAL_GOALS.map(g => `<button type="button" class="filter-pill ${prefs.goal === g.key ? 'active' : ''}" data-meal-goal="${g.key}">${g.label}</button>`).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">忌口 / 过敏（可多选）</label>
            <div class="pill-row">${D.ALLERGEN_OPTIONS.map(a => `<button type="button" class="filter-pill ${(prefs.allergies || []).includes(a) ? 'active' : ''}" data-meal-allergy="${a}">${a}</button>`).join('')}</div>
          </div>
          <div class="form-grid">
            <div><label class="field-label">用餐人数</label><input class="glass-input" type="number" id="meal-people" min="1" max="10" value="${prefs.people || 1}" /></div>
            <div><label class="field-label">每餐可用时间 (分钟)</label><input class="glass-input" type="number" id="meal-minutes" min="5" max="120" value="${prefs.minutes || 30}" /></div>
          </div>
          <div class="pref-group">
            <label class="field-label">家里现有食材（逗号分隔）</label>
            <input class="glass-input" id="meal-ingredients" value="${esc(prefs.ingredients || '')}" placeholder="如：鸡胸肉,西兰花,鸡蛋" />
          </div>
          <div class="pref-group">
            <label class="field-label">今天身体状态</label>
            <div class="pill-row">${D.MEAL_FEELS.map(f => `<button type="button" class="filter-pill ${prefs.feel === f.key ? 'active' : ''}" data-meal-feel="${f.key}">${f.label}</button>`).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">口味</label>
            <button type="button" class="filter-pill ${prefs.sweetTooth ? 'active' : ''}" data-meal-sweet>${prefs.sweetTooth ? '🍬 偏甜口' : '甜口：关'}</button>
          </div>
          <button type="button" class="glass-btn accent apply-btn" data-action="apply-prefs">确定 · 按输入生成方案</button>
        </details>

        <div class="detail-section">
          ${rec.mode === 'ingredients' ? `
            <h4>根据你的食材，可以做这些菜</h4>
            <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.7;margin:6px 0 10px;">${rec.reasons.map(r => `<div>· ${esc(r)}</div>`).join('')}</div>
            <div class="dish-list">
              ${rec.dishes.map(d => `
                <div class="dish-item">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong style="font-size:13.5px;">${esc(d.name)}</strong>
                    <span class="soft-tag">${d.min} 分钟 · ${d.ratio >= 1 ? '✅ 食材齐全' : '还缺 ' + d.missing.join('、')}</span>
                  </div>
                </div>
              `).join('') || '<div class="setting-sub">现有食材与忌口组合后没有可直接匹配的菜谱，可以在上方输入里补充其他食材或换一道菜。</div>'}
            </div>
          ` : `
            <h4>推荐方案：${esc(plan.name)}（${plan.totalCalories} 千卡 · ${esc(plan.tag)}）</h4>
            <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.7;margin:6px 0 10px;">${rec.reasons.map(r => `<div>· ${esc(r)}</div>`).join('')}</div>
            <div class="meal-pills">
              ${[
                { key: 'breakfast', label: '早餐', item: plan.breakfast },
                { key: 'lunch', label: '午餐', item: plan.lunch },
                { key: 'dinner', label: '晚餐', item: plan.dinner },
              ].map(m => `
                <button type="button" class="meal-pill ${log[m.key] ? 'checked' : ''}" data-toggle-meal="${m.key}">
                  <div class="meal-pill-top"><span>${m.label} · ${m.item.kcal}kcal</span><span>${log[m.key] ? '✓ 已吃' : '点我打卡'}</span></div>
                  <div class="meal-pill-dish" style="white-space:normal;">${esc(m.item.dish)}</div>
                </button>
              `).join('')}
            </div>
          `}
        </div>
      `;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, 'meals', state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal === 'fitness') {
      state.fitness.prefs = state.fitness.prefs || { goal: 'shape', level: 'beginner', minutes: 15, focus: 'full', equipment: 'none', quiet: false, feel: 'normal' };
      const prefs = state.fitness.prefs;
      const rec = D.buildFitnessRecommendation(prefs, state.gender, state);
      const plan = rec.plan;
      const log = state.fitness.logs[today];
      const entry = engineEnsureEntry('fitness', { defaultDemand: prefs.demandText || '' });
      const mins = String(Math.floor(fitnessTimer.seconds / 60)).padStart(2, '0');
      const secs = String(fitnessTimer.seconds % 60).padStart(2, '0');
      const fitChart = [];
      for (let i = 6; i >= 0; i--) {
        const dk = D.addDaysKey(-i);
        const lg = state.fitness.logs[dk];
        fitChart.push({ label: dk.slice(5), value: lg ? (lg.minutes || 0) : 0 });
      }
      const fitQ = (fitnessSearch.q || '').trim().toLowerCase();
      const fitGroup = fitnessSearch.group || '全部';
      const fitMatches = D.FITNESS_LIBRARY.filter(ex => {
        const okGroup = fitGroup === '全部' || ex.group === fitGroup;
        const okQ = !fitQ || ex.name.toLowerCase().includes(fitQ) || (ex.cues || []).some(c => c.toLowerCase().includes(fitQ));
        return okGroup && okQ;
      });
      titleWrap.innerHTML = `${iconChipHtml('fitness', '#6B9B6E')}<div><div style="font-size:16px;font-weight:750;">健身训练</div><div style="font-size:12px;color:var(--text-secondary);">${esc(entry && entry.plan ? entry.plan.title : plan.name)}</div></div>`;
      const fitNoteMode = !!String(prefs.note || '').trim();
      const fitPill = (active, attr, label) => `<button type="button" class="filter-pill ${active ? 'active' : ''} ${fitNoteMode ? 'locked' : ''}" ${attr} ${fitNoteMode ? 'disabled' : ''}>${label}</button>`;
      body.innerHTML = `
        ${engineDemandCardHtml('fitness', entry, { placeholder: ENGINE_PLACEHOLDER.fitness })}
        ${entry ? enginePlanHtml('fitness', entry, {}) : ''}

        <div class="detail-section" style="text-align:center;">
          <h4>实时训练计时器</h4>
          <div class="timer-display" id="fitness-timer-clock">${mins}:${secs}</div>
          <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
            <button type="button" class="glass-btn accent" data-action="toggle-fitness-timer">${fitnessTimer.running ? '暂停计时' : '开始训练'}</button>
            <button type="button" class="glass-btn done-pill" data-action="finish-fitness">${log?.done ? '更新今日完成记录' : '完成训练并打卡'}</button>
          </div>
        </div>

        <div class="detail-section">
          <h4>近 7 天训练时长（分钟）</h4>
          ${historyBarSvg(fitChart, '#6B9B6E')}
        </div>

        <details class="detail-section custom-details">
          <summary>🎯 修改详细偏好（性别 / 目标 / 部位 / 时长 / 水平 / 器械 / 状态）</summary>
          ${fitNoteMode ? '<div style="font-size:11.5px;color:var(--text-tertiary);margin-bottom:8px;">已由你的输入接管，下方内置选项已停用（清空输入可恢复手动选择）</div>' : ''}
          <div class="pref-group">
            <label class="field-label">性别（影响训练侧重与强度）</label>
            <div class="pill-row">${D.GENDER_OPTIONS.map(gd => `<button type="button" class="filter-pill ${(state.gender || 'female') === gd.key ? 'active' : ''}" data-set-gender="${gd.key}">${gd.label}</button>`).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">目标</label>
            <div class="pill-row">${D.FITNESS_GOALS.map(g => fitPill(prefs.goal === g.key, `data-fit-goal="${g.key}"`, g.label)).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">想练的部位</label>
            <div class="pill-row">${D.FITNESS_FOCUSES.map(f => fitPill(prefs.focus === f.key, `data-fit-focus="${f.key}"`, f.label)).join('')}</div>
          </div>
          <div class="form-grid">
            <div><label class="field-label">想练时长 (分钟)</label><input class="glass-input" type="number" id="fit-minutes" min="5" max="120" value="${prefs.minutes || 15}" /></div>
            <div><label class="field-label">水平</label><select class="glass-input" id="fit-level">${D.FITNESS_LEVELS.map(l => `<option value="${l.key}" ${prefs.level === l.key ? 'selected' : ''}>${l.label}</option>`).join('')}</select></div>
          </div>
          <div class="pref-group">
            <label class="field-label">有无器械</label>
            <div class="pill-row">${D.FITNESS_EQUIPMENTS.map(eq => fitPill(prefs.equipment === eq.key, `data-fit-equipment="${eq.key}"`, eq.label)).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">今天身体状态</label>
            <div class="pill-row">${D.FITNESS_FEELS.map(f => fitPill(prefs.feel === f.key, `data-fit-feel="${f.key}"`, f.label)).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">环境</label>
            ${fitPill(prefs.quiet, 'data-fit-quiet', prefs.quiet ? '🤫 低噪音（宿舍/夜间）' : '低噪音：关')}
          </div>
          <div class="pref-group">
            <label class="field-label">你的具体想法 / 目标（随便写）</label>
            <input class="glass-input" id="fit-note" value="${esc(prefs.note || '')}" placeholder="如：想减肚子、想练出马甲线…" />
          </div>
          <button type="button" class="glass-btn accent apply-btn" data-action="apply-prefs">确定 · 按输入生成方案</button>
        </details>

        <details class="detail-section custom-details">
          <summary>🏋️ 动作库搜索（${D.FITNESS_LIBRARY.length} 个精选动作）</summary>
          <input class="glass-input" id="fitness-search-input" value="${esc(fitnessSearch.q)}" placeholder="搜动作名或要点，如：深蹲 / 肩" style="margin-bottom:8px;" />
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
            ${['全部', ...D.FITNESS_GROUPS].map(g => `<button type="button" class="filter-pill ${fitGroup === g ? 'active' : ''}" data-fitness-group="${g}">${g}</button>`).join('')}
          </div>
          ${fitMatches.length === 0 ? '<div class="setting-sub">没有匹配的动作</div>' : fitMatches.map(ex => `
            <div class="exercise-item">
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <strong style="font-size:13.5px;">${esc(ex.name)}</strong>
                <span class="soft-tag">${esc(ex.group)} · ${esc(ex.reps)}</span>
              </div>
              <div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">${(ex.cues || []).map(esc).join(' · ')}</div>
              ${ex.reason ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">${esc(ex.reason)}</div>` : ''}
              ${ex.alt && ex.alt.length ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">替代：${ex.alt.map(a => `${a.c} → ${a.n} (${a.p})`).join('；')}</div>` : ''}
            </div>
          `).join('')}
        </details>
      `;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, 'fitness', state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal === 'sleep') {
      const sp = D.buildSleepPlan(state.sleep, state);
      const curHours = sp.log ? sp.log.hours : 7.5;
      const screenSleep = ensureScreenSleep();
      const recentSessions = (screenSleep.sessions || []).slice().sort((a, b) => b.start - a.start).slice(0, 8);
      const sleepChart = [];
      for (let i = 6; i >= 0; i--) {
        const dk = D.addDaysKey(-i);
        const lg = state.sleep.logs[dk];
        sleepChart.push({ label: dk.slice(5), value: lg ? (lg.hours || 0) : 0 });
      }
      const entry = engineEnsureEntry('sleep', { defaultDemand: state.sleep.demandText || '' });
      titleWrap.innerHTML = `${iconChipHtml('sleep', '#7E6FA8')}<div><div style="font-size:16px;font-weight:750;">睡眠管理</div><div style="font-size:12px;color:var(--text-secondary);">${sp.log && sp.log.source === 'screen' ? '屏幕自动监测 · ' : ''}昨晚复盘与今晚入睡计划</div></div>`;
      body.innerHTML = `
        ${engineDemandCardHtml('sleep', entry, { placeholder: ENGINE_PLACEHOLDER.sleep })}
        ${entry ? enginePlanHtml('sleep', entry, {}) : ''}

        <form id="sleep-form" class="detail-section">
          <h4>记录昨晚实际睡眠与作息计划</h4>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span style="font-size:13px;">昨晚睡了 <strong id="sleep-range-val" style="font-size:20px;color:var(--accent);">${curHours}</strong> 小时</span>
            <span style="font-size:12px;color:var(--text-tertiary);">目标 ${sp.target} 小时</span>
          </div>
          <input type="range" name="hours" min="3" max="12" step="0.5" value="${curHours}" style="width:100%;accent-color:#6B57D6;" oninput="document.getElementById('sleep-range-val').textContent=this.value" />
          <div class="form-grid" style="margin-top:12px;">
            <div><label class="field-label">预计睡觉时间</label><input class="glass-input" type="time" name="bedTime" value="${esc(state.sleep.bedTime || sp.bedTime)}" /></div>
            <div><label class="field-label">预计起床时间</label><input class="glass-input" type="time" name="wakeTime" value="${esc(state.sleep.wakeTime || '07:15')}" /></div>
            <div><label class="field-label">每晚目标时长（小时）</label><input class="glass-input" type="number" step="0.5" min="5" max="11" name="target" value="${sp.target}" /></div>
          </div>
          <div style="font-size:12px;color:var(--text-secondary);margin-top:8px;">按你的计划：预计 ${esc(sp.bedTime)} 睡 → ${esc(sp.wakeTime)} 起，约 ${sp.plannedHours} 小时。</div>
          <button type="submit" class="glass-btn accent" style="margin-top:12px;">保存并重算今晚建议</button>
        </form>

        <div class="detail-section">
          <h4>近 7 天睡眠时长（小时）</h4>
          ${historyBarSvg(sleepChart, '#7E6FA8')}
        </div>

        <details class="detail-section custom-details">
          <summary>🛏 备选睡前仪式（${esc(sp.ritual.label)}）</summary>
          <div style="font-size:14px;font-weight:700;margin-bottom:8px;">${sp.blockStart} 开始降刺激 → ${sp.bedTime} 上床</div>
          ${sp.ritual.actions.map((a, i) => `<div style="font-size:13px;padding:4px 0;">${i + 1}. ${esc(a)}</div>`).join('')}
          <button type="button" class="mini-chip-btn" style="margin-top:10px;" data-action="cycle-sleep-ritual">换一套睡前仪式</button>
        </details>

        <details class="detail-section custom-details">
          <summary>📱 屏幕亮灭自动监测睡眠（内置 · 常开）</summary>
          <div style="font-size:12px;color:var(--text-secondary);line-height:1.7;">
            • 手机锁屏 / 切到后台算「熄屏」；亮屏回到页面算「亮屏」。<br/>
            • 夜间（20:00–06:00）持续熄屏满 <strong>60 分钟</strong> → 确认入睡；午间（11:00–16:00）熄屏满 <strong>20 分钟</strong> → 算小睡。<br/>
            • 睡眠中亮屏 ≤ 1 分钟仍算睡眠；亮屏超过 1 分钟或 15 分钟内断续亮屏 ≥3 次算醒来。<br/>
            • 需保持页面在后台或浏览器里运行；关闭浏览器 / 清除缓存期间无法记录。
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button type="button" class="mini-chip-btn" data-action="reanalyze-screen-sleep">立即重新分析</button>
            <button type="button" class="mini-chip-btn" data-action="clear-screen-events">清空屏幕记录</button>
          </div>
          ${recentSessions.length ? `
            <div style="margin-top:12px;">
              <div style="font-size:12px;font-weight:700;color:var(--text-tertiary);margin-bottom:6px;">最近识别到的睡眠片段</div>
              ${recentSessions.map(sn => `
                <div class="dish-item" style="margin-bottom:5px;">
                  <span>${sn.kind === 'night' ? '🌙 夜间' : '💤 午睡'} · ${sn.date}</span>
                  <span>${esc(sn.startText)}–${esc(sn.endText)} · ${Math.floor(sn.minutes / 60)}h${sn.minutes % 60 ? (sn.minutes % 60) + 'm' : ''}
                    ${sn.interrupted ? ' · 中断' : ''}${sn.ongoing ? ' · 进行中' : ''}${sn.shortLights ? ' · 短暂亮屏 ' + sn.shortLights + ' 次' : ''}
                  </span>
                </div>
              `).join('')}
            </div>
          ` : '<div style="font-size:12px;color:var(--text-tertiary);margin-top:10px;">还没有识别到睡眠片段：锁屏保持一段时间后回来会自动记录。当前已记录屏幕事件 ' + (screenSleep.events || []).length + ' 条。</div>'}
        </details>
      `;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, 'sleep', state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal === 'tasks') {
      titleWrap.innerHTML = `${iconChipHtml('check', '#4C8C7A')}<div><div style="font-size:16px;font-weight:750;">事项清单</div><div style="font-size:12px;color:var(--text-secondary);">带截止时间的事项会自动进入首页时间轴</div></div>`;
      body.innerHTML = `
        <div class="wr-gen-root" data-gen-entry="tasks"></div>
        <form id="task-add-form" class="detail-section">
          <h4>添加新事项</h4>
          <div class="form-grid">
            <div><label class="field-label">标题</label><input class="glass-input" name="title" placeholder="例如：明天 14:00 交项目材料" required /></div>
            <div><label class="field-label">分类与优先级</label>
              <div style="display:flex;gap:8px;">
                <select class="glass-input" name="category"><option value="work">工作</option><option value="life">生活</option><option value="other">其他</option></select>
                <select class="glass-input" name="priority"><option value="1">高优</option><option value="2" selected>普通</option><option value="3">低</option></select>
              </div>
            </div>
          </div>
          <div style="margin-top:10px;display:flex;gap:10px;align-items:end;flex-wrap:wrap;">
            <div style="flex:1;min-width:180px;"><label class="field-label">今日截止时间（可选）</label><input class="glass-input" type="time" name="dueTime" /></div>
            <button type="submit" class="glass-btn accent">添加到待办</button>
          </div>
        </form>
        <div class="detail-section">
          <h4>全部事项 (${state.tasks.length})</h4>
          <div class="check-list">
            ${state.tasks.length === 0 ? '<div class="setting-sub">还没有事项</div>' : state.tasks.map(t => {
              const sched = taskActiveSchedule(t.id);
              return `
              <div class="check-row task-row" data-task-id="${esc(t.id)}">
                <button type="button" class="check-box ${t.done ? 'checked' : ''}" data-toggle-task="${t.id}">${t.done ? '✓' : ''}</button>
                <span class="check-label ${t.done ? 'done' : ''}">${esc(t.title)}</span>
                <span class="check-meta">${t.dueAt ? new Date(t.dueAt).toTimeString().slice(0, 5) : '无时间'}</span>
                <button type="button" class="order-btn" data-delete-task="${t.id}" title="删除">✕</button>
                <div class="task-row-actions">
                  ${sched
                    ? `<button type="button" class="mini-chip-btn task-sched-chip" data-task-view-schedule="${esc(t.id)}" title="查看该待办对应的日程">${esc(taskScheduleLabel(sched))} · 查看日程</button>`
                    : `<button type="button" class="mini-chip-btn primary" data-task-schedule="${esc(t.id)}">安排时间</button>`}
                  <button type="button" class="mini-chip-btn" data-task-focus="${esc(t.id)}" title="打开专注空间，以该待办为内容开始或查看专注">为此专注</button>
                </div>
              </div>
            `; }).join('')}
          </div>
        </div>
      `;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, 'tasks', state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal === 'medicine') {
      titleWrap.innerHTML = `${iconChipHtml('pill', '#B56B66')}<div><div style="font-size:16px;font-weight:750;">吃药提醒与打卡</div><div style="font-size:12px;color:var(--text-secondary);">自动同步到今日时间轴</div></div>`;
      body.innerHTML = `
        <form id="med-add-form" class="detail-section">
          <h4>添加常备药 / 补剂</h4>
          <div class="form-grid">
            <div><label class="field-label">药品名称</label><input class="glass-input" name="name" placeholder="如：维生素 C" required /></div>
            <div><label class="field-label">剂量</label><input class="glass-input" name="dose" placeholder="如：1 片 · 饭后" /></div>
            <div><label class="field-label">每日服药时间</label><input class="glass-input" type="time" name="time" value="08:30" /></div>
            <div style="display:flex;align-items:end;"><button type="submit" class="glass-btn accent" style="width:100%;">添加药品</button></div>
          </div>
        </form>
        <div class="detail-section">
          <h4>今日服药清单</h4>
          <div class="check-list">
            ${state.medicines.length === 0 ? '<div class="setting-sub">暂无常备药</div>' : state.medicines.map(m => {
              const taken = !!(m.takenDates && m.takenDates[today]);
              return `
                <div class="check-row">
                  <button type="button" class="check-box ${taken ? 'checked' : ''}" data-toggle-med="${m.id}">${taken ? '✓' : ''}</button>
                  <span class="check-label ${taken ? 'done' : ''}">${esc(m.name)} (${esc(m.dose)})</span>
                  <span class="check-meta">${esc(m.time)}</span>
                  <button type="button" class="order-btn" data-delete-med="${m.id}" title="删除">✕</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    if (activeModal === 'memo') {
      titleWrap.innerHTML = `${iconChipHtml('note', '#C08A52')}<div><div style="font-size:16px;font-weight:750;">备忘录</div><div style="font-size:12px;color:var(--text-secondary);">内容里写时间（如“明天9点”）可一键转待办</div></div>`;
      body.innerHTML = `
        <form id="memo-add-form" class="detail-section">
          <h4>记一条新备忘</h4>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <input class="glass-input" name="title" placeholder="标题（可选）" />
            <textarea class="glass-input" name="content" rows="3" placeholder="写下想法、灵感或含时间的约定…" required></textarea>
            <button type="submit" class="glass-btn accent" style="align-self:flex-start;">保存备忘</button>
          </div>
        </form>
        <div class="detail-section">
          <h4>全部备忘 (${state.memos.length})</h4>
          ${state.memos.map(m => {
            const det = D.detectMemoTime(m.content);
            return `
              <div style="padding:10px 0;border-bottom:1px solid var(--glass-hairline);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <strong>${m.pinned ? '📌 ' : ''}${esc(m.title || '(无标题)')}</strong>
                  <div style="display:flex;gap:6px;">
                    ${det ? `<button type="button" class="mini-chip-btn primary" data-memo-to-task="${m.id}">建为事项 (${esc(det.label)})</button>` : ''}
                    <button type="button" class="order-btn" data-pin-memo="${m.id}" title="置顶">📌</button>
                    <button type="button" class="order-btn" data-delete-memo="${m.id}" title="删除">✕</button>
                  </div>
                </div>
                <div style="font-size:12.5px;color:var(--text-secondary);margin-top:4px;white-space:pre-wrap;">${esc(m.content)}</div>
              </div>
            `;
          }).join('')}
        </div>
      `;
      return;
    }

    if (activeModal === 'work') {
      const weekdays = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
      const wk = state.work;
      const starts = wk.periodStarts || [];
      const weekSlots = (wk.slots || []).filter(s => D.courseOccursInWeek(s.weeks, wk.weekNumber));

      // 网格单元格：周几-节次 → 课程列表
      const cellMap = {};
      for (const s of weekSlots) {
        for (let p = s.startPeriod; p <= s.endPeriod; p++) {
          const key = s.weekday + '-' + p;
          (cellMap[key] = cellMap[key] || []).push(s);
        }
      }
      const gridRows = starts.map((st, pi) => {
        const p = pi + 1;
        const cells = [1, 2, 3, 4, 5, 6, 7].map(d => {
          const list = cellMap[d + '-' + p] || [];
          if (!list.length) return '<div class="course-cell"></div>';
          const s = list[0];
          const more = list.length > 1 ? `<span class="course-cell-more">+${list.length - 1}</span>` : '';
          return `<div class="course-cell has-course" style="--slot-color:${esc(s.color || '#60798C')};"><span class="course-cell-name">${esc(s.name)}</span>${more}</div>`;
        }).join('');
        return `<div class="course-grid-row"><div class="course-cell course-cell-label">${st}</div>${cells}</div>`;
      }).join('');

      titleWrap.innerHTML = `${iconChipHtml('school', '#60798C')}<div><div style="font-size:16px;font-weight:750;">课表管理</div><div style="font-size:12px;color:var(--text-secondary);">第 ${wk.weekNumber} 周 · 本周 ${weekSlots.length} 门课</div></div>`;
      body.innerHTML = `
        ${(wk.slots || []).length === 0 ? `
          <div class="detail-section">
            <div class="custom-safety">还没有课表数据：把教务系统课表信息粘贴到下方「粘贴课表文本一键导入」，导入后会生成周网格和每日上课提醒。
            ${(state.occupationId || 'office') === 'teacher' ? ' 老师日常准备：提前备好教案/课件，课前 10 分钟检查教室设备；课间喝温水、做踝泵伸展缓解久站。' : ''}
            ${(state.occupationId || 'office') === 'student' ? ' 学生今日自习建议：复习今天课程 20 分钟 + 1 个 25 分钟专注块，整理作业和考试截止日期。' : ''}
            </div>
          </div>
        ` : ''}
        <div class="detail-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h4 style="margin:0;">周课表网格</h4>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="glass-btn" data-action="week-prev">‹</button>
              <span style="font-weight:750;">第 ${wk.weekNumber} 周</span>
              <button type="button" class="glass-btn" data-action="week-next">›</button>
            </div>
          </div>
          <div class="course-grid">
            <div class="course-grid-row course-grid-head">
              <div class="course-cell course-cell-label"></div>
              ${weekdays.slice(1).map(w => `<div class="course-cell">${w}</div>`).join('')}
            </div>
            ${gridRows}
          </div>
        </div>

        <div class="detail-section">
          <h4>粘贴课表文本一键导入</h4>
          <p style="font-size:12px;color:var(--text-secondary);margin:0 0 8px;">支持教务系统「课表信息」整段文本、CSV / Tab 分隔、固定 7 列（课程,星期,开始节,结束节,教师,地点,周数），自动按表头认列。</p>
          <textarea id="course-import-text" class="glass-input" rows="6" placeholder="课程名称,星期,开始节数,结束节数,教师,地点,周数&#10;数据结构,一,3,4,王老师,逸夫楼101,1-16&#10;计算机网络,三,1,2,李老师,信工楼415,1-8"></textarea>
          <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap;">
            <button type="button" class="glass-btn accent" data-action="import-course-text">解析并导入</button>
            <label class="glass-btn" style="cursor:pointer;margin:0;">导入 CSV / TXT 文件<input type="file" id="course-file-input" accept=".csv,.txt" style="display:none" /></label>
            <label class="glass-btn" style="cursor:pointer;margin:0;">导入 Excel (.xlsx)<input type="file" id="course-excel-input" accept=".xlsx,.xls" style="display:none" /></label>
            <button type="button" class="glass-btn" data-action="export-course-xlsx">导出 Excel (.xlsx)</button>
          </div>
          <div id="course-import-result" style="font-size:12px;margin-top:8px;line-height:1.7;color:var(--text-secondary);"></div>
        </div>

        <div class="detail-section">
          <h4>节次作息设置（当前 ${starts.length} 节）</h4>
          <div class="form-grid">
            <div><label class="field-label">每节时长 (分钟)</label><input class="glass-input" type="number" id="period-minutes" min="5" max="180" value="${wk.periodMinutes || 45}" /></div>
            <div><label class="field-label">第一节上课</label><input class="glass-input" id="period-first" value="${starts[0] || '08:00'}" /></div>
            <div><label class="field-label">课间 (分钟)</label><input class="glass-input" type="number" id="period-break" min="0" max="60" value="10" /></div>
            <div><label class="field-label">节数</label><input class="glass-input" type="number" id="period-count" min="4" max="14" value="${starts.length}" /></div>
          </div>
          <button type="button" class="glass-btn" data-action="gen-periods" style="margin-top:8px;">按上面参数铺满节次</button>
          <div class="period-editor" id="period-editor" style="margin-top:10px;">
            ${starts.map((t, i) => `<div class="period-row"><span>第${i + 1}节</span><input class="glass-input" data-period-start="${i}" value="${t}" /></div>`).join('')}
          </div>
          <button type="button" class="glass-btn accent" data-action="save-periods" style="margin-top:10px;">保存作息并重算课表</button>
        </div>

        <form id="course-add-form" class="detail-section">
          <h4>手动添加课程</h4>
          <div class="form-grid">
            <div><label class="field-label">课程名称</label><input class="glass-input" name="name" placeholder="如：数据结构" required /></div>
            <div><label class="field-label">教师</label><input class="glass-input" name="teacher" placeholder="如：王老师" /></div>
            <div><label class="field-label">地点</label><input class="glass-input" name="location" placeholder="如：逸夫楼 101" /></div>
            <div><label class="field-label">星期</label><select class="glass-input" name="weekday">${[1,2,3,4,5,6,7].map(d => `<option value="${d}">${weekdays[d]}</option>`).join('')}</select></div>
            <div><label class="field-label">第几节开始 / 结束</label>
              <div style="display:flex;gap:6px;">
                <input class="glass-input" type="number" name="start" min="1" max="14" value="1" />
                <input class="glass-input" type="number" name="end" min="1" max="14" value="2" />
              </div>
            </div>
            <div><label class="field-label">周数</label><input class="glass-input" name="weeks" value="1-16" placeholder="1-16 / 1-5,7-11单" /></div>
          </div>
          <button type="submit" class="glass-btn accent" style="margin-top:10px;">加入课表</button>
        </form>

        <div class="detail-section">
          <h4>本周课程 (${weekSlots.length})</h4>
          <div class="timetable-grid">
            ${weekSlots.map(s => `
              <div class="course-slot-card" style="--slot-color:${esc(s.color || '#60798C')};">
                <div style="display:flex;justify-content:space-between;align-items:start;">
                  <strong style="font-size:13px;">${esc(s.name)}</strong>
                  <button type="button" class="order-btn" data-delete-course="${s.id}" style="width:22px;height:22px;">✕</button>
                </div>
                <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">${weekdays[s.weekday]} 第 ${s.startPeriod}-${s.endPeriod} 节 · ${esc(s.weeks || '全周')}周${s.teacher ? ' · ' + esc(s.teacher) : ''}</div>
                <div style="font-size:11.5px;color:var(--text-tertiary);">${esc(s.location || '地点待定')}</div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
      return;
    }

    if (activeModal === 'wardrobe') {
      state.wardrobe.prefs = state.wardrobe.prefs || { style: 'casual' };
      const wp = D.buildWardrobePlan(state);
      titleWrap.innerHTML = `${iconChipHtml('shirt', '#C77BC4')}<div><div style="font-size:16px;font-weight:750;">衣品穿搭 · 智能衣橱</div><div style="font-size:12px;color:var(--text-secondary);">${wp.noteMode ? '按你的需求定制' : esc(wp.styleLabel) + ' 风格'} · 体感 ${wp.feelsLike}°C</div></div>`;
      body.innerHTML = `
        <div class="detail-section">
          <h4>今天想穿的风格（结合天气出建议）</h4>
          <div class="pill-row">
            ${D.STYLE_OPTIONS.map(s => `<button type="button" class="filter-pill ${!wp.noteMode && wp.style === s.key ? 'active' : ''} ${wp.noteMode ? 'locked' : ''}" data-wardrobe-style="${s.key}" ${wp.noteMode ? 'disabled' : ''}>${s.label}</button>`).join('')}
          </div>
          ${wp.noteMode ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:6px;">已由你的输入接管，上方风格选项已停用（清空输入可恢复手动选择）</div>` : ''}
          <div class="pref-group" style="margin-top:10px;">
            <label class="field-label">场合 / 其他要求（随便写）</label>
            <input class="glass-input" id="wardrobe-note" value="${esc(state.wardrobe.prefs.note || '')}" placeholder="如：今天有面试、想显瘦一点…" />
          </div>
          <button type="button" class="glass-btn accent apply-btn" data-action="apply-prefs">确定 · 按输入生成方案</button>
        </div>
        <div class="detail-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <h4 style="margin:0;">今日推荐搭配</h4>
            <button type="button" class="mini-chip-btn" data-action="cycle-outfit">换一套搭配</button>
          </div>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:10px;">${esc(wp.reason)}</div>
          <div class="outfit-row">
            ${wp.pieces.map(p => `
              <div class="outfit-piece">
                ${p.image
                  ? `<span class="outfit-swatch outfit-photo" style="background-image:url(${esc(p.image)});"></span>`
                  : `<span class="outfit-swatch" style="background:${esc(p.colorHex || '#ccc')};"></span>`}
                <div><div class="outfit-name">${esc(p.name)}</div><div class="outfit-meta">${esc(p.category)} · 保暖 ${p.warmth}/5</div></div>
              </div>
            `).join('')}
          </div>
        </div>
        <form id="wardrobe-add-form" class="detail-section">
          <h4>录入新单品</h4>
          <div class="form-grid">
            <div><label class="field-label">单品名称</label><input class="glass-input" name="name" placeholder="如：卡其色风衣" required /></div>
            <div><label class="field-label">分类</label><select class="glass-input" name="category"><option value="top">上衣</option><option value="bottom">下装</option><option value="outer">外套</option><option value="shoes">鞋履</option></select></div>
            <div><label class="field-label">风格标签</label><select class="glass-input" name="style"><option value="">不标记</option><option value="casual">休闲</option><option value="commute">通勤</option><option value="formal">正式</option></select></div>
            <div><label class="field-label">色系名称</label><input class="glass-input" name="color" value="米白" /></div>
            <div><label class="field-label">保暖度 (1轻薄 - 5羽绒)</label><input class="glass-input" type="number" name="warmth" min="1" max="5" value="3" /></div>
          </div>
          <div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap;">
            <label class="glass-btn" style="cursor:pointer;margin:0;">📷 拍照录入<input type="file" id="wardrobe-photo-input" accept="image/*" style="display:none" /></label>
            ${wardrobePhoto ? `<div style="display:flex;align-items:center;"><img src="${esc(wardrobePhoto)}" style="width:56px;height:56px;object-fit:cover;border-radius:10px;" /><button type="button" class="order-btn" data-action="clear-wardrobe-photo" style="width:18px;height:18px;margin-left:4px;">✕</button></div>` : ''}
          </div>
          <button type="submit" class="glass-btn accent" style="margin-top:10px;">收入衣橱</button>
        </form>
        <div class="detail-section">
          <h4>我的衣橱 (${state.wardrobe.items.length} 件)</h4>
          <div class="outfit-row">
            ${state.wardrobe.items.map(it => `
              <div class="outfit-piece">
                ${it.image
                  ? `<span class="outfit-swatch outfit-photo" style="background-image:url(${esc(it.image)});"></span>`
                  : `<span class="outfit-swatch" style="background:${esc(it.colorHex || '#ddd')};"></span>`}
                <span style="font-size:12.5px;font-weight:600;">${esc(it.name)}</span>
                <button type="button" class="order-btn" data-delete-wardrobe="${it.id}" style="width:20px;height:20px;">✕</button>
              </div>
            `).join('')}
          </div>
        </div>
      `;
      return;
    }

    if (activeModal === 'period') {
      const pp = D.buildPeriodPlan(state.period);
      const cyc = state.period.cycleLength || 28;
      const cd = D.cycleDayOn(state.period, new Date());
      const phaseColors = { menstrual: '#B4657A', follicular: '#6B9B6E', ovulation: '#C09358', luteal: '#8A6BA8' };
      let cycleSegs = '';
      for (let d = 1; d <= cyc; d++) {
        const ph = D.phaseOf(d);
        const isToday = cd === d;
        cycleSegs += `<div class="cycle-seg" style="background:${phaseColors[ph.key]};${isToday ? 'box-shadow:0 0 0 2px var(--text-primary);' : ''}" title="第${d}天 · ${ph.label}"></div>`;
      }
      const nextDays = cd != null ? D.daysToNextPeriod(cd, cyc) : null;
      const entry = engineEnsureEntry('period', { defaultDemand: state.period.demandText || '' });
      titleWrap.innerHTML = `${iconChipHtml('heart', '#B4657A')}<div><div style="font-size:16px;font-weight:750;">生理期记录与预测</div><div style="font-size:12px;color:var(--text-secondary);">隐私数据仅存本机</div></div>`;
      body.innerHTML = `
        ${engineDemandCardHtml('period', entry, { placeholder: ENGINE_PLACEHOLDER.period })}
        ${entry ? enginePlanHtml('period', entry, {}) : ''}
        <div class="detail-section">
          <h4>当前状态</h4>
          <div style="font-size:16px;font-weight:750;margin-bottom:6px;">${pp.hasData ? `${pp.phaseLabel} · 周期第 ${pp.cycleDay} 天` : '暂未记录'}</div>
          <div style="font-size:13px;color:var(--text-secondary);">${esc(pp.headline)}</div>
        </div>
        <div class="detail-section">
          <h4>周期地图（${cyc} 天周期）</h4>
          <div class="cycle-bar">${cycleSegs}</div>
          <div class="cycle-legend">
            <span><i style="background:#B4657A"></i>经期 1-5</span>
            <span><i style="background:#6B9B6E"></i>卵泡期 6-13</span>
            <span><i style="background:#C09358"></i>排卵期 14-16</span>
            <span><i style="background:#8A6BA8"></i>黄体期 17-${cyc}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:8px;">${cd != null ? `今天是周期第 ${cd} 天 · ${D.phaseOf(cd).label}${nextDays != null ? ' · 距下次经期约 ' + nextDays + ' 天' : ''}。${D.phaseOf(cd).hint}` : '设置开始日期后，这里会显示你今天处于哪个阶段'}</div>
        </div>
        <details class="detail-section custom-details">
          <summary>📝 更新经期开始日 / 周期长度</summary>
          <form id="period-form">
            <div class="form-grid">
              <div><label class="field-label">开始日期</label><input class="glass-input" type="date" name="startDate" value="${esc(state.period.lastStartDate || today)}" /></div>
              <div><label class="field-label">平均周期长度（天）</label><input class="glass-input" type="number" name="cycleLength" min="20" max="45" value="${state.period.cycleLength || 28}" /></div>
            </div>
            <button type="submit" class="glass-btn accent" style="margin-top:10px;">保存记录</button>
          </form>
        </details>
      `;
      return;
    }

    if (activeModal === 'sports') {
      state.sports.prefs = state.sports.prefs || { type: '全部', venue: '不限', minutes: 30, feel: 'normal', note: '' };
      const sp = state.sports.prefs;
      const rec = D.buildSportRecommendation(sp, state.weather, state.gender, state);
      const sLog = state.sports.logs[today];
      titleWrap.innerHTML = `${iconChipHtml('sport', '#E0653A')}<div><div style="font-size:16px;font-weight:750;">运动 · 推荐与记录</div><div style="font-size:12px;color:var(--text-secondary);">${esc(rec.pick.name)} · ${rec.pick.min} 分钟</div></div>`;
      const sportNoteMode = !!String(sp.note || '').trim();
      const sportPill = (active, attr, label) => `<button type="button" class="filter-pill ${!sportNoteMode && active ? 'active' : ''} ${sportNoteMode ? 'locked' : ''}" ${attr} ${sportNoteMode ? 'disabled' : ''}>${label}</button>`;
      body.innerHTML = `
        <div class="detail-section">
          <h4>你的需求（改完下面推荐实时更新）</h4>
          ${sportNoteMode ? '<div style="font-size:11.5px;color:var(--text-tertiary);margin-bottom:8px;">已由你的输入接管，下方内置选项已停用（清空输入可恢复手动选择）</div>' : ''}
          <div class="pref-group">
            <label class="field-label">性别（影响运动类型与强度推荐）</label>
            <div class="pill-row">${D.GENDER_OPTIONS.map(gd => `<button type="button" class="filter-pill ${(state.gender || 'female') === gd.key ? 'active' : ''}" data-set-gender="${gd.key}">${gd.label}</button>`).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">偏好类型</label>
            <div class="pill-row">${D.SPORT_TYPES.map(t => sportPill(sp.type === t.key, `data-sport-type="${t.key}"`, t.label)).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">场地</label>
            <div class="pill-row">${D.SPORT_VENUES.map(v => sportPill(sp.venue === v.key, `data-sport-venue="${v.key}"`, v.label)).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">今天身体状态</label>
            <div class="pill-row">${D.SPORT_FEELS.map(f => sportPill(sp.feel === f.key, `data-sport-feel="${f.key}"`, f.label)).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">可用时长 (分钟)</label>
            <input class="glass-input" type="number" id="sport-minutes" min="5" max="240" value="${sp.minutes || 30}" />
          </div>
          <div class="pref-group">
            <label class="field-label">你的具体想法 / 目标（随便写，如：想暴汗减肥、想在家轻松动一动）</label>
            <input class="glass-input" id="sport-note" value="${esc(sp.note || '')}" placeholder="自由输入你的需求…" />
          </div>
          <button type="button" class="glass-btn accent apply-btn" data-action="apply-prefs">确定 · 按输入生成方案</button>
        </div>

        <div class="detail-section">
          <h4>推荐：${esc(rec.pick.name)}（约 ${rec.pick.min} 分钟）</h4>
          <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.7;margin:6px 0 10px;">${rec.reasons.map(r => `<div>· ${esc(r)}</div>`).join('')}</div>
          <div style="font-size:12px;font-weight:700;color:var(--text-tertiary);margin-bottom:6px;">其他可选</div>
          <div class="pill-row">${rec.list.slice(1).map(s => `<span class="soft-tag">${esc(s.name)} · ${s.min}分</span>`).join('')}</div>
        </div>

        <div class="detail-section">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
            <h4 style="margin:0;">🏃 跑步监测</h4>
            <button type="button" class="mini-chip-btn primary" data-action="open-run">进入跑步监测</button>
          </div>
          <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.6;">记录配速、时间、里程，并生成跑步路线图${(state.sports.runs || []).length ? ` · 已有 ${state.sports.runs.length} 次记录` : ''}${runTracker.active ? ' · 当前正在跑步中' : ''}</div>
        </div>

        <form id="sport-log-form" class="detail-section">
          <h4>记录今天做的运动</h4>
          <div class="form-grid">
            <div><label class="field-label">运动项目</label><input class="glass-input" name="activity" value="${esc(sLog?.activity || '')}" placeholder="如：跑步 5 公里" required /></div>
            <div><label class="field-label">时长 (分钟)</label><input class="glass-input" type="number" name="minutes" min="1" value="${sLog?.minutes || ''}" placeholder="30" /></div>
          </div>
          <input class="glass-input" name="note" value="${esc(sLog?.note || '')}" placeholder="感受备注（可选）" style="margin-top:8px;" />
          <button type="submit" class="glass-btn accent" style="margin-top:10px;">记录运动</button>
        </form>
      `;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, 'sports', state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal === 'run') {
      state.sports = state.sports || { prefs: {}, logs: {}, runs: [] };
      state.sports.runs = state.sports.runs || [];
      const runs = state.sports.runs;
      let viewing = null;
      if (!runTracker.active) {
        if (runTracker.viewRunId) viewing = runs.find(r => r.id === runTracker.viewRunId) || null;
        if (!viewing && runs.length) viewing = runs[0];
      }
      const displayTime = runTracker.active ? runTracker.elapsedSec : (viewing ? viewing.durationSec : 0);
      const displayDist = runTracker.active ? runTracker.distanceM : (viewing ? viewing.distanceM : 0);
      const displayPace = runTracker.active ? runCalcPace() : (viewing ? viewing.paceSecPerKm : 0);
      const curPace = runTracker.active ? runCurrentPace() : 0;
      const shownPoints = runTracker.active ? runTracker.points : (viewing ? viewing.points : []);
      const statusText = runTracker.active
        ? (runTracker.paused ? '已暂停' : (runTracker.simulated ? '模拟跑步中' : '跑步中'))
        : (viewing ? '最近一次记录' : '准备开始');
      titleWrap.innerHTML = `${iconChipHtml('sport', '#E0653A')}<div><div style="font-size:16px;font-weight:750;">跑步监测</div><div style="font-size:12px;color:var(--text-secondary);">配速 · 时间 · 里程 · 路线图</div></div>`;
      body.innerHTML = `
        <div class="detail-section" style="text-align:center;">
          <span class="soft-tag" style="display:inline-block;margin-bottom:10px;">${statusText}</span>
          <div class="run-stats">
            <div class="run-stat"><span class="run-stat-label">用时</span><strong id="run-time">${runFmtTime(displayTime)}</strong></div>
            <div class="run-stat"><span class="run-stat-label">里程 (km)</span><strong id="run-dist">${(displayDist / 1000).toFixed(2)}</strong></div>
            <div class="run-stat"><span class="run-stat-label">平均配速</span><strong id="run-pace">${runFmtPace(displayPace)}</strong><span class="run-stat-unit">/km</span></div>
            <div class="run-stat"><span class="run-stat-label">当前配速</span><strong id="run-curpace">${runFmtPace(curPace)}</strong><span class="run-stat-unit">/km</span></div>
          </div>
          <div class="pill-row" style="justify-content:center;margin-top:14px;">
            ${runTracker.active ? `
              <button type="button" class="glass-btn accent" data-action="run-pause">${runTracker.paused ? '▶ 继续' : '⏸ 暂停'}</button>
              <button type="button" class="glass-btn done-pill" data-action="run-finish">结束并保存</button>
            ` : `
              <button type="button" class="glass-btn accent" data-action="run-start">开始跑步 (GPS)</button>
              <button type="button" class="glass-btn" data-action="run-sim">模拟跑步（演示）</button>
            `}
          </div>
          <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:10px;">
            ${runTracker.active
              ? (runTracker.simulated ? '演示模式：用模拟轨迹演示配速 / 里程 / 路线图' : '正在用定位记录轨迹，请保持页面在前台并允许定位权限')
              : '真实跑步会调用手机定位记录轨迹；无定位时可点「模拟跑步」体验'}
          </div>
        </div>

        <div class="detail-section">
          <h4>跑步路线图${runTracker.active ? '（实时）' : ''}</h4>
          <div id="run-map">${routeMapSvg(shownPoints)}</div>
        </div>

        <div class="detail-section">
          <h4>成绩海报（可保存 / 分享）</h4>
          <canvas id="run-poster-canvas" width="720" height="1080" class="poster-preview" style="max-width:220px;width:100%;margin:0 auto 12px;display:block;"></canvas>
          <div class="pill-row">
            <button type="button" class="glass-btn accent" data-action="run-poster">📸 保存海报图片</button>
            <button type="button" class="glass-btn" data-action="run-share">📤 分享给朋友</button>
          </div>
          <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:8px;line-height:1.6;">海报包含跑步路线图、里程、用时、配速和消耗；手机上保存为图片后会进入相册/下载，也可以直接通过系统分享发给朋友。</div>
        </div>

        ${runs.length ? `
          <div class="detail-section">
            <h4>历史跑步记录 (${runs.length})</h4>
            ${runs.slice(0, 8).map(r => `
              <div class="dish-item clickable" data-view-run="${r.id}" style="cursor:pointer;margin-bottom:5px;">
                <span>${esc(r.date)}</span>
                <span>${(r.distanceM / 1000).toFixed(2)} km · ${runFmtTime(r.durationSec)} · ${runFmtPace(r.paceSecPerKm)}/km</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      `;
      setTimeout(animateRunPosterPreview, 30);
      return;
    }

    if (activeModal === 'entertainment') {
      state.entertainment.prefs = state.entertainment.prefs || { mood: 'relax', minutes: 30 };
      const ep = state.entertainment.prefs;
      const rec = D.buildLeisureRecommendation(ep, state);
      const log = state.entertainment.logs[today];
      titleWrap.innerHTML = `${iconChipHtml('game', '#8A6BA8')}<div><div style="font-size:16px;font-weight:750;">娱乐与放松</div><div style="font-size:12px;color:var(--text-secondary);">高质量休息也是生产力的组成部分</div></div>`;
      const entNoteMode = !!String(ep.note || '').trim();
      body.innerHTML = `
        <div class="detail-section">
          <h4>你现在的状态（改完下面推荐实时更新）</h4>
          ${entNoteMode ? '<div style="font-size:11.5px;color:var(--text-tertiary);margin-bottom:8px;">已由你的输入接管，上方内置选项已停用（清空输入可恢复手动选择）</div>' : ''}
          <div class="pref-group">
            <label class="field-label">心情</label>
            <div class="pill-row">${D.LEISURE_MOODS.map(m => `<button type="button" class="filter-pill ${!entNoteMode && ep.mood === m.key ? 'active' : ''} ${entNoteMode ? 'locked' : ''}" data-ent-mood="${m.key}" ${entNoteMode ? 'disabled' : ''}>${m.label}</button>`).join('')}</div>
          </div>
          <div class="pref-group">
            <label class="field-label">可用时长 (分钟)</label>
            <input class="glass-input" type="number" id="ent-minutes" min="5" max="240" value="${ep.minutes || 30}" />
          </div>
          <div class="pref-group">
            <label class="field-label">具体想做的事（随便写）</label>
            <input class="glass-input" id="ent-note" value="${esc(ep.note || '')}" placeholder="如：想看电影、想出门走走…" />
          </div>
          <button type="button" class="glass-btn accent apply-btn" data-action="apply-prefs">确定 · 按输入生成方案</button>
        </div>

        <div class="detail-section">
          <h4>推荐：${esc(rec.pick.name)}（${rec.pick.minutes} 分钟）</h4>
          <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.7;margin:6px 0 10px;">${rec.reasons.map(r => `<div>· ${esc(r)}</div>`).join('')}</div>
          <button type="button" class="glass-btn accent" data-quick-ent="${esc(rec.pick.name)}">就做这个</button>
        </div>

        <div class="detail-section">
          <h4>其他休闲灵感</h4>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${D.LEISURE_PICKS.map(p => `
              <button type="button" class="mini-chip-btn" data-quick-ent="${esc(p.name)}">${esc(p.name)} (${p.minutes}m)</button>
            `).join('')}
          </div>
        </div>
        <form id="ent-form" class="detail-section">
          <h4>记录今日放松活动</h4>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <input class="glass-input" name="activity" value="${esc(log?.activity || '')}" placeholder="今天做了什么开心/放松的事？" required />
            <input class="glass-input" name="note" value="${esc(log?.note || '')}" placeholder="心情或感想备注（可选）" />
            <button type="submit" class="glass-btn accent" style="align-self:flex-start;">记录今天</button>
          </div>
        </form>
      `;
      return;
    }

    if (activeModal === 'mood') {
      titleWrap.innerHTML = `${iconChipHtml('heart', '#6B57D6')}<div><div style="font-size:16px;font-weight:750;">心情与健康</div><div style="font-size:12px;color:var(--text-secondary);">记录与回看，不构成医疗诊断；数据只保存在本机</div></div>`;
      body.innerHTML = '';
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, 'mood', state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal === 'smart-links') {
      titleWrap.innerHTML = `${iconChipHtml('star', '#6B57D6')}<div><div style="font-size:16px;font-weight:750;">跨模块建议</div><div style="font-size:12px;color:var(--text-secondary);">小智规则建议 · 先草稿、后确认、可撤销</div></div>`;
      body.innerHTML = '';
      if (typeof window.__wrSmartLinksMount === 'function') { try { window.__wrSmartLinksMount(body, state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal.startsWith('custom:')) {
      const id = activeModal.slice(7);
      const cm = state.customModules.find(x => x.id === id);
      if (!cm) { try { body.innerHTML = ''; titleWrap.innerHTML = ''; } catch (_) {} return closeModal(); }
      // 自定义模块 2.0：只渲染统一核心组件与概览，不再叠加旧版方案/记录区块
      if (cm.tool && Number(cm.tool.version) === 2 && typeof window.__wrModuleInsightsMount === 'function') {
        const toolColor = /^#[0-9a-fA-F]{6}$/.test(String(cm.color || '')) ? cm.color : '#0E7490';
        const toolSub = String(cm.goalInput || (cm.tool.purpose) || '本地记录').slice(0, 60);
        titleWrap.innerHTML = `${iconChipHtml(cm.icon || 'star', toolColor)}<div><div style="font-size:16px;font-weight:750;">${esc(cm.name)}</div><div style="font-size:12px;color:var(--text-secondary);">${esc(toolSub)}</div></div>`;
        body.innerHTML = '';
        try { window.__wrModuleInsightsMount(body, activeModal, state); } catch (e) { console.error(e); }
        return;
      }
      const plan = ensureCustomPlan(cm);
      const todayRec = cm.records[today];
      const st = customModuleStats(cm, plan, today);
      const tasksAll = Array.isArray(plan.tasks) ? plan.tasks : [];
      const todayTaskMap = (cm.taskDone && cm.taskDone[today]) || {};
      const alts = Array.isArray(plan.alternatives) ? plan.alternatives : [];
      const altIndex = (Number(plan.altIndex) || 0) % (1 + alts.length);
      const activeAlt = altIndex > 0 ? alts[altIndex - 1] : null;
      let altTasks = (activeAlt && Array.isArray(activeAlt.tips) && activeAlt.tips.length)
        ? activeAlt.tips.map(t => ({ title: t.title, desc: t.keyPoint || '', amountOrDuration: t.durationOrAmount || '', tips: t.keyPoint || '', alternatives: [] }))
        : null;
      if (altTasks && altTasks.length < 3) {
        tasksAll.forEach(pt => { if (altTasks.length < 3 && !altTasks.some(x => x.title === pt.title)) altTasks.push(Object.assign({}, pt)); });
      }
      const showTasks = altTasks || tasksAll;
      const reasons = Array.isArray(plan.reasons) ? plan.reasons : [];
      const safety = (Array.isArray(plan.safetyTips) && plan.safetyTips.length) ? plan.safetyTips : ['量力而行，身体不适时请先暂停'];
      const details = Array.isArray(plan.details) ? plan.details : [];
      const metricsItems = (plan.metrics && Array.isArray(plan.metrics.items)) ? plan.metrics.items : [];
      const library = Array.isArray(plan.library) ? plan.library : [];
      const aiReady = state.aiConfig && state.aiConfig.mode === 'cloud' && state.aiConfig.apiKey;
      const isScene = plan.type === 'scene' && Array.isArray(plan.slots) && plan.slots.length > 0;
      const sceneGenerated = isScene && plan.generated;
      const color = cm.color || plan.color || '#0E7490';
      titleWrap.innerHTML = `${iconChipHtml(cm.icon || plan.icon || 'star', color)}<div><div style="font-size:16px;font-weight:750;">${esc(cm.name)}</div><div style="font-size:12px;color:var(--text-secondary);">${esc(plan.subtitle || plan.category || '')}</div></div>`;

      // 需求输入入口（所有自定义模块通用：一句话输入 + 快捷胶囊 + 推断默认）
      const goalVal = cm.goalInput || ((plan.userGoal && plan.userGoal !== cm.name) ? plan.userGoal : '');
      const customQuick = cm.presetId === 'prepare_lesson' ? ENGINE_QUICK.lesson
        : (cm.presetId === 'paper_search' || cm.presetId === 'law_search' || cm.presetId === 'field_watch')
          ? ['帮我找近一周大模型论文', '违约金过高如何调整', '大模型推理加速 本周目标读论文']
          : (plan.category === '宠物' ? ['喂猫', '给仓鼠布置笼子', '遛狗']
          : (plan.sceneKey === '旅游出行' ? ['成都3天舒适美食', '杭州2天经济人文']
          : ['给仓鼠布置笼子', '准备产品经理面试', '减脂餐 乳糖不耐', '每周复盘']));
      const goalHtml = `
        <div class="detail-section demand-card" style="padding-bottom:10px;">
          <label class="field-label">💬 一句话说需求（缺失参数自动推断并标注默认；点下面按钮才调用 AI）</label>
          <div class="demand-input-row">
            <input class="glass-input" id="custom-goal-input" style="flex:1;min-width:160px;" value="${esc(goalVal)}" placeholder="${esc(cm.presetId === 'prepare_lesson' ? '如：幼儿园 让孩子们了解数字简单加法 / 初二 数学 勾股定理 讲练结合' : '如：给仓鼠布置笼子 / 准备产品经理面试 / 减脂餐 乳糖不耐')}" />
            <button type="button" class="glass-btn accent" data-action="custom-generate-from-goal" data-cmid="${cm.id}">✨ 生成 / 更新方案</button>
          </div>
          <div class="pill-row demand-quick">
            ${customQuick.map(q => `<button type="button" class="mini-chip-btn" data-custom-quick="${esc(q)}" data-cmid="${cm.id}">${esc(q)}</button>`).join('')}
          </div>
          <div class="engine-ai-note">${engineAiReady()
            ? '已配置 DeepSeek：仅在点「生成 / 换一套 / 微调」时调用一次（8 秒超时、严格 JSON + 本地规则校验，失败自动回退本地规则并缓存）。'
            : '未配置 API Key：使用本地规则 + 跨模块上下文生成并缓存；刷新/下次打开直接读缓存，不重复调用。'}</div>
        </div>
      `;

      // 检索类模块（论文查找 / 法规检索 / 领域动态）：关键词 + 官方入口 + 免责/核验提示
      const lookup = plan.lookup;
      const lookupKeywordVal = cm.lookupKeyword || '';
      const lookupSaved = Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : [];
      const lookupSummary = cm.lookupSummary || null;
      const lookupHtml = lookup ? `
        <div class="detail-section">
          <h4>${esc(lookup.title || '检索入口')}</h4>
          <div style="font-size:12px;color:var(--text-secondary);line-height:1.65;">${esc(lookup.disclaimer || '')}</div>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
            <input class="glass-input" id="custom-lookup-keyword" style="flex:1;min-width:160px;" value="${esc(lookupKeywordVal)}" placeholder="${esc(lookup.placeholder || '输入检索关键词…')}" />
            <button type="button" class="glass-btn accent" data-action="custom-lookup-save" data-cmid="${cm.id}">保存关键词</button>
          </div>
          <div class="pill-row" style="margin-top:8px;">
            ${(lookup.entries || []).map((e, i) => `<button type="button" class="mini-chip-btn" data-action="custom-lookup-open" data-cmid="${cm.id}" data-entry-index="${i}">${esc(e.name)} ↗</button>`).join('')}
            <button type="button" class="mini-chip-btn" data-action="custom-lookup-copy" data-cmid="${cm.id}">复制关键词</button>
            ${aiReady ? `<button type="button" class="mini-chip-btn" data-action="custom-lookup-ai" data-cmid="${cm.id}">✨ 更新今日摘要</button>` : ''}
          </div>
          <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:6px;line-height:1.6;">本地只保存关键词、检索入口与笔记，不编造实时内容；请通过官方入口检索并核对原文。${aiReady ? ' 配置了 DeepSeek 时可点击「更新今日摘要」，结果会标注生成时间并缓存。' : ''}</div>
          ${lookupSaved.length ? `<div style="font-size:12px;margin-top:8px;line-height:1.8;">已保存关键词：${lookupSaved.map(x => `<span class="soft-tag" style="margin-right:4px;">${esc(typeof x === 'string' ? x : x.text)}</span>`).join('')}</div>` : ''}
          ${lookupSummary ? `<div class="lookup-summary" style="margin-top:10px;">
            <div style="font-size:12px;font-weight:700;margin-bottom:4px;">今日摘要（${esc(lookupSummary.engine || 'AI')} · 生成于 ${esc(lookupSummary.at || '')}${lookupSummary.keyword ? ' · 关键词「' + esc(lookupSummary.keyword) + '」' : ''}）</div>
            <div style="font-size:12.5px;color:var(--text-secondary);white-space:pre-wrap;line-height:1.7;">${esc(lookupSummary.text || '')}</div>
            <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:6px;">以上内容由模型基于关键词生成，需以官方来源/论文原文/现行法规核验，不构成正式专业意见。</div>
          </div>` : ''}
        </div>
      ` : '';

      // 职业模块关键输入（折叠在「调整 / 生成我的方案」中，打开先看默认方案）
      let occInputHtml = '';
      if (Array.isArray(cm.inputFields) && cm.inputFields.length) {
        const mi = cm.moduleInputs || {};
        const occFields = cm.inputFields.map(f => {
          const v = (mi[f.key] !== undefined && mi[f.key] !== '') ? mi[f.key] : (f.default || '');
          if (f.type === 'select') {
            return `<div><label class="field-label">${esc(f.label)}</label><select class="glass-input" id="occ-input-${f.key}">${(f.options || []).map(o => `<option value="${esc(o)}" ${String(v) === String(o) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
          }
          return `<div><label class="field-label">${esc(f.label)}</label><input class="glass-input" id="occ-input-${f.key}" ${f.type === 'number' ? 'type="number" min="1"' : ''} value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" /></div>`;
        }).join('');
        occInputHtml = `
          <details class="detail-section custom-details">
            <summary>🎯 调整 / 生成我的方案（${esc(cm.inputFields.slice(0, 3).map(f => f.label.replace(/（.*?）/g, '')).join(' · '))}…）</summary>
            <div class="form-grid" style="margin-top:8px;">${occFields}</div>
            <button type="button" class="glass-btn accent apply-btn" data-action="custom-occ-generate" data-cmid="${cm.id}">✨ 生成方案</button>
            <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:6px;">不填也能使用默认方案；填完点「生成方案」会按表单参数生成（配置了 DeepSeek 时调用一次，失败回退本地）。</div>
          </details>
        `;
      }

      // 场景规划型：顶部补充信息表单（2~4 个关键槽位）
      let slotFormHtml = '';
      if (isScene) {
        const vals = plan.sceneValues || {};
        const fields = plan.slots.map(s => {
          const v = (vals[s.key] !== undefined && vals[s.key] !== '') ? vals[s.key] : (s.default !== undefined ? s.default : '');
          if (s.type === 'select') {
            return `<div><label class="field-label">${esc(s.label)}</label><select class="glass-input" id="custom-slot-${s.key}" data-slot-key="${s.key}">${(s.options || []).map(o => `<option value="${esc(o)}" ${String(v) === String(o) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
          }
          return `<div><label class="field-label">${esc(s.label)}</label><input class="glass-input" id="custom-slot-${s.key}" data-slot-key="${s.key}" ${s.type === 'number' ? 'type="number" min="1"' : ''} value="${esc(v)}" placeholder="${esc(s.placeholder || '')}" /></div>`;
        }).join('');
        const slotInner = `<div class="form-grid" style="margin-top:8px;">${fields}</div>
          <button type="button" class="glass-btn accent apply-btn" data-action="custom-plan-generate" data-cmid="${cm.id}">${sceneGenerated ? '🔄 重新生成方案' : '✨ 生成方案'}</button>`;
        slotFormHtml = sceneGenerated
          ? `<details class="detail-section custom-details"><summary>✏️ 修改补充信息（关键槽位已解析，可调整后重新生成）</summary>${slotInner}</details>`
          : `<div class="detail-section"><h4>补充信息（填好后生成专属方案）</h4>${slotInner}</div>`;
      }

      // 今日方案区（结论 + 指标 + 推断默认 + 理由 + 可勾选任务 + 关键提问）
      const parsedInfo = plan.parsed || {};
      const inferred = [].concat(parsedInfo.inferred || [], (parsedInfo.defaults || []).map(d => d.indexOf('已按') === 0 ? d : '已按默认：' + d));
      const keyPrompts = Array.isArray(plan.keyPrompts) ? plan.keyPrompts : [];
      const examples = Array.isArray(plan.examples) ? plan.examples : [];
      const tasksHtml = `
        <div class="detail-section engine-plan">
          <h4>今日方案${activeAlt ? '（换一套：' + esc(activeAlt.title) + '）' : ''}</h4>
          <div class="engine-title">${esc(plan.conclusion || plan.cardConclusion || '')}</div>
          ${activeAlt && activeAlt.desc ? `<div style="font-size:12px;color:var(--text-secondary);margin-bottom:6px;">${esc(activeAlt.desc)}</div>` : ''}
          ${metricsItems.length ? `<div class="pill-row" style="margin:8px 0;">${metricsItems.map(m => `<span class="soft-tag">${esc(m.label)}：${esc(m.value)}</span>`).join('')}</div>` : ''}
          ${inferred.length ? `<div class="engine-inferred">${inferred.map(x => `<span class="soft-tag">${esc(x)}</span>`).join('')}</div>` : ''}
          ${reasons.length ? `<div class="engine-reasons">${reasons.map(r => `<div>· ${esc(r)}</div>`).join('')}</div>` : ''}
          ${(() => {
            const yMap = (cm.taskDone && cm.taskDone[D.addDaysKey(-1)]) || {};
            const yDone = Object.keys(yMap).filter(k => yMap[k]).length;
            if (st.doneToday === 0 && yDone === 0 && !todayRec && tasksAll.length > 0) {
              return '<div class="engine-skip-hint">昨天/今天都没勾选也没关系：可以点下面「换一套」或「一句话微调」把步骤调短/换个时间，不需要补打卡。</div>';
            }
            return '';
          })()}
          <div class="custom-tip-list">
            ${showTasks.map((t, i) => {
              const checked = !altTasks && !!todayTaskMap[i];
              return `<div class="custom-task-row ${checked ? 'done' : ''}">
                ${altTasks ? '' : `<button type="button" class="check-box ${checked ? 'checked' : ''}" data-toggle-custom-task="${cm.id}" data-task-index="${i}" title="${checked ? '取消完成' : '标记完成'}">${checked ? '✓' : ''}</button>`}
                <div style="flex:1;min-width:0;">
                  <div class="custom-tip-top"><span>${esc(t.title || '')}</span><span class="soft-tag">${esc(t.amountOrDuration || '')}</span></div>
                  <div class="custom-tip-key">${esc(t.desc || t.tips || '')}</div>
                  ${t.tips && t.desc && t.tips !== t.desc ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">要点：${esc(t.tips)}</div>` : ''}
                  ${Array.isArray(t.alternatives) && t.alternatives.length ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">替代：${t.alternatives.map(esc).join('；')}</div>` : ''}
                </div>
              </div>`;
            }).join('')}
          </div>
          ${(keyPrompts.length || examples.length) ? `
            <details class="custom-details" style="margin-top:8px;">
              <summary>💡 关键提问 / 例子 / 执行话术（${keyPrompts.length + examples.length}）</summary>
              <ul class="custom-detail-ul">${keyPrompts.map(x => `<li>${esc(x)}</li>`).join('')}${examples.map(x => `<li>例：${esc(x)}</li>`).join('')}</ul>
            </details>` : ''}
        </div>
      `;

      const safetyHtml = `<div class="detail-section"><div class="custom-safety">⚠️ 安全与注意事项：${safety.map(s => esc(s)).join('；')}</div></div>`;
      const feedbackHtml = `<div class="detail-section engine-feedback-wrap">${engineFeedbackHtml('custom', { cmid: cm.id })}</div>`;

      const actionsHtml = `
        <div class="detail-section" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          ${alts.length ? `<button type="button" class="mini-chip-btn primary" data-action="custom-alt" data-cmid="${cm.id}">🔁 换一套（同受众不同版本）</button>` : ''}
          <button type="button" class="mini-chip-btn" data-delete-custom="${cm.id}" style="color:var(--danger);">删除此模块</button>
        </div>
      `;

      // 记录与可视化（进度环 + 近7天柱状图 + 记录输入，保存按钮吸底）
      const statsHtml = `
        <div class="detail-section">
          <h4>记录与可视化</h4>
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:10px;">
            ${svgRingHtml(st.pct / 100, color, 64, 6.5, st.pct + '%', st.doneToday + '/' + (tasksAll.length || 1))}
            <div style="flex:1;min-width:150px;">
              <div style="font-size:13px;font-weight:700;">今日完成 ${st.doneToday}/${tasksAll.length || 1} 项</div>
              <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">近 7 天完成趋势</div>
              ${historyBarSvg(st.days, color)}
            </div>
          </div>
          <input class="glass-input" id="custom-record-text" value="${esc(todayRec?.text || '')}" placeholder="${esc((plan.recordFields && plan.recordFields.placeholder) || '记录今天完成了什么…')}" />
          ${isScene ? `<input class="glass-input" id="custom-record-cost" type="number" min="0" value="${esc(todayRec?.cost || '')}" placeholder="花费（元，可选）" style="margin-top:8px;" />` : ''}
          <input class="glass-input" id="custom-record-note" value="${esc(todayRec?.note || '')}" placeholder="备注（可选）" style="margin-top:8px;" />
          <div class="custom-sticky-actions">
            <button type="button" class="glass-btn accent" style="width:100%;justify-content:center;" data-save-custom-record="${cm.id}">${todayRec ? '更新今日记录' : '完成打卡 / 记录今天'}</button>
            ${todayRec ? `<div style="font-size:12px;color:var(--text-secondary);margin-top:6px;">今日已记录：${esc(todayRec.text)}${todayRec.cost ? ' · 花费 ' + esc(todayRec.cost) + ' 元' : ''}${todayRec.note ? '（' + esc(todayRec.note) + '）' : ''}</div>` : ''}
          </div>
        </div>
      `;

      // 资料库（折叠 + 搜索过滤）
      const libHtml = library.length ? `
        <details class="detail-section custom-details">
          <summary>📚 资料库 / 清单（${library.length}）</summary>
          <input class="glass-input" id="custom-lib-search" placeholder="搜索资料库（如：火锅 / 住宿 / 动作名）" style="margin:8px 0;" />
          <div id="custom-lib-list" style="max-height:260px;overflow:auto;">
            ${library.map(it => `<div class="custom-lib-item" data-lib-text="${esc(((it.title || '') + ' ' + (it.desc || '') + ' ' + (it.category || '') + ' ' + (it.keywords || '')).toLowerCase())}"><span class="soft-tag">${esc(it.category || '资料')}</span> <strong style="font-size:12.5px;">${esc(it.title || '')}</strong><div style="font-size:12px;color:var(--text-secondary);line-height:1.55;margin-top:2px;">${esc(it.desc || '')}</div></div>`).join('')}
          </div>
        </details>
      ` : '';

      if (isScene && !sceneGenerated) {
        body.innerHTML = `${goalHtml}${occInputHtml}${lookupHtml}${slotFormHtml}
          <div class="detail-section">
            <div style="font-size:14px;font-weight:750;margin-bottom:6px;">${esc(plan.conclusion || plan.cardConclusion || '先补充关键信息，马上生成专属方案')}</div>
            <div style="font-size:12.5px;color:var(--text-secondary);line-height:1.65;">${esc(plan.cardReason || '')}</div>
            <div class="custom-tip-list" style="margin-top:10px;">${(plan.dailyTips || []).map(t => `<div class="custom-tip-item" style="cursor:default;"><div class="custom-tip-top"><span>${esc(t.title || '')}</span><span class="soft-tag">${esc(t.durationOrAmount || '')}</span></div><div class="custom-tip-key">${esc(t.keyPoint || '')}</div></div>`).join('')}</div>
          </div>
          ${safetyHtml}${actionsHtml}`;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, activeModal, state); } catch (e) { console.error(e); } }
        return;
      }

      if (isScene && sceneGenerated) {
        const detailBlocks = details.map(sec => `<div class="detail-section"><h4>${esc(sec.heading || '')}</h4><ul class="custom-detail-ul">${(sec.items || []).map(it => `<li>${esc(it)}</li>`).join('')}</ul></div>`).join('');
        body.innerHTML = `${goalHtml}${occInputHtml}${lookupHtml}${tasksHtml}${safetyHtml}${feedbackHtml}${slotFormHtml}${detailBlocks}${actionsHtml}${statsHtml}${libHtml}`;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, activeModal, state); } catch (e) { console.error(e); } }
        return;
      }

      // 日常习惯型
      body.innerHTML = `${goalHtml}${occInputHtml}${lookupHtml}${tasksHtml}${safetyHtml}${feedbackHtml}
        <details class="detail-section custom-details" ${cm.presetId === 'prepare_lesson' ? 'open' : ''}>
          <summary>查看完整方案（${details.length} 部分${alts.length ? ' · ' + alts.length + ' 个备选' : ''}）</summary>
          ${details.map(sec => `<div style="margin-top:8px;"><div style="font-weight:700;font-size:13px;">${esc(sec.heading || '')}</div><ul class="custom-detail-ul">${(sec.items || []).map(it => `<li>${esc(it)}</li>`).join('')}</ul></div>`).join('')}
          ${alts.length ? `<div style="margin-top:10px;"><div style="font-weight:700;font-size:13px;">备选方案</div>${alts.map((a, i) => `<div style="font-size:12.5px;color:var(--text-secondary);margin-top:4px;">${i + 1}. <strong>${esc(a.title)}</strong>：${esc(a.desc || '')}</div>`).join('')}</div>` : ''}
        </details>
        ${actionsHtml}${statsHtml}${libHtml}`;
      if (typeof window.__wrModuleInsightsMount === 'function') { try { window.__wrModuleInsightsMount(body, activeModal, state); } catch (e) { console.error(e); } }
      return;
    }

    if (activeModal === 'occupation-onboarding') {
      titleWrap.innerHTML = `${iconChipHtml('star', '#6B57D6')}<div><div style="font-size:16px;font-weight:750;">先选择你的职业</div><div style="font-size:12px;color:var(--text-secondary);">首页会按职业预置默认模块与零输入建议，可随时在「我的」里更改</div></div>`;
      body.innerHTML = `
        <div class="detail-section">
          <div class="occupation-grid">
            ${D.OCCUPATION_PRESETS.map(o => `
              <button type="button" class="occupation-card ${(state.occupationId || 'office') === o.id ? 'active' : ''}" data-set-occupation="${o.id}">
                ${iconChipHtml(o.icon, o.color)}
                <div><div style="font-weight:750;font-size:14px;">${esc(o.name)}</div><div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px;line-height:1.45;">${esc(o.desc)}</div></div>
              </button>
            `).join('')}
          </div>
        </div>
        <div class="detail-section" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
          <span style="font-size:12px;color:var(--text-tertiary);">可随时更改，历史记录都会保留</span>
          <button type="button" class="glass-btn" data-action="skip-occupation">先跳过（默认上班族）</button>
        </div>
      `;
      return;
    }

    if (activeModal === 'new-custom') {
      titleWrap.innerHTML = `${iconChipHtml('star', '#0E7490')}<div><div style="font-size:16px;font-weight:750;">新建自定义模块</div></div>`;
      body.innerHTML = `
        <form id="custom-add-form" class="detail-section">
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div><label class="field-label">模块名称</label><input class="glass-input" name="name" placeholder="例如：喂猫、吃维生素、每天背单词15分钟、练肩、整理房间" required /></div>
            <div><label class="field-label">类别（可选 · 不选自动识别）</label>
              <select class="glass-input" name="category">
                <option value="auto">自动识别</option>
                <optgroup label="日常习惯型（直接出今日建议）">
                  <option value="宠物">宠物</option>
                  <option value="健康用药">健康用药</option>
                  <option value="学习">学习</option>
                  <option value="运动">运动</option>
                  <option value="植物">植物</option>
                  <option value="饮食饮水">饮食饮水</option>
                  <option value="家务事务">家务事务</option>
                  <option value="睡眠放松">睡眠放松</option>
                </optgroup>
                <optgroup label="场景规划型（先填关键信息再生成方案）">
                  <option value="旅游出行">旅游</option>
                  <option value="出差">出差</option>
                  <option value="装修">装修</option>
                  <option value="求职面试">求职 / 面试</option>
                  <option value="备考计划">备考</option>
                  <option value="聚会">聚会</option>
                  <option value="搬家">搬家</option>
                  <option value="理财">理财</option>
                  <option value="通用规划">通用规划（其他）</option>
                </optgroup>
              </select>
            </div>
            <div><label class="field-label">补充限制（可选）</label><input class="glass-input" name="extra" placeholder="如：15分钟 / 晚上 / 无器械 / 乳糖不耐 / 不吃糖" /></div>
            <div style="font-size:11.5px;color:var(--text-tertiary);line-height:1.6;">只输入关键词也会自动生成：今日结论、3~4 条建议、安全提示、完整方案和备选方案，创建后直接可用。</div>
            <div class="form-grid">
              <div><label class="field-label">图标</label><select class="glass-input" name="icon"><option value="water">水滴</option><option value="star">星星</option><option value="check">完成</option><option value="fitness">运动</option><option value="note">笔记</option><option value="sleep">睡眠</option><option value="heart">爱心</option><option value="meal">餐食</option><option value="sun">太阳</option><option value="game">游戏</option><option value="school">学习</option></select></div>
              <div><label class="field-label">主题色</label><select class="glass-input" name="color"><option value="#0E7490">深青</option><option value="#6B57D6">薰衣草紫</option><option value="#4C8C7A">森林绿</option><option value="#C77BC4">樱花粉</option></select></div>
            </div>
            <button type="submit" class="glass-btn accent" style="align-self:flex-start;">创建并添加到首页</button>
          </div>
        </form>
      `;
      return;
    }

    if (activeModal === 'ai-settings') {
      const cfg = state.aiConfig;
      titleWrap.innerHTML = `${iconChipHtml('star', '#6B57D6')}<div><div style="font-size:16px;font-weight:750;">小智 AI 助手设置</div></div>`;
      body.innerHTML = `
        <form id="ai-settings-form" class="detail-section">
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div><label class="field-label">作答模式</label>
              <select class="glass-input" name="mode">
                <option value="local" ${cfg.mode === 'local' ? 'selected' : ''}>纯本地常识库（不联网 · 无需 Key）</option>
                <option value="cloud" ${cfg.mode === 'cloud' ? 'selected' : ''}>云端大模型（OpenAI 兼容接口）</option>
              </select>
            </div>
            <div class="form-grid">
              <div><label class="field-label">接口 Base URL</label><input class="glass-input" name="baseUrl" value="${esc(cfg.baseUrl)}" /></div>
              <div><label class="field-label">模型名称</label><input class="glass-input" name="model" value="${esc(cfg.model)}" /></div>
            </div>
            <div><label class="field-label">API Key（默认关闭；仅保存在本机浏览器 localStorage，不写入公开代码）</label><input class="glass-input" type="password" name="apiKey" value="${esc(cfg.apiKey)}" placeholder="sk-...（留空 = 纯本地规则）" /></div>
            <div style="font-size:11.5px;color:var(--text-tertiary);line-height:1.6;">配置后：仅在点击「生成 / 换一套 / 一句话微调」时调用一次 DeepSeek（8 秒超时，严格 JSON + 本地规则校验，失败自动回退本地并缓存）；日常打开弹窗、打卡、看图表只读本地缓存，不重复调用。纯前端部署不会内置或硬编码任何 Key。</div>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;"><input type="checkbox" name="includeContext" ${cfg.includeContext ? 'checked' : ''} /> 允许把今日睡眠/待办/天气摘要发给模型</label>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--warning);"><input type="checkbox" name="includePeriod" ${cfg.includePeriod ? 'checked' : ''} /> 允许共享生理期数据（默认关闭，谨慎开启）</label>
            <button type="submit" class="glass-btn accent" style="align-self:flex-start;">保存 AI 配置</button>
          </div>
        </form>
      `;
      return;
    }

    if (activeModal === 'export-backup') {
      titleWrap.innerHTML = `${iconChipHtml('check', '#4A78C2')}<div><div style="font-size:16px;font-weight:750;">导出本地数据备份</div></div>`;
      body.innerHTML = `
        <form id="export-enc-form" class="detail-section">
          <h4>方式一：口令加密导出（推荐）</h4>
          <p style="font-size:12px;color:var(--text-secondary);margin:0 0 10px;">采用浏览器 Web Crypto PBKDF2 + AES-256-GCM 加密。口令至少 8 位，丢失后无法找回。</p>
          <div class="form-grid">
            <div><label class="field-label">备份口令（≥ 8 位）</label><input class="glass-input" type="password" name="p1" minlength="8" required /></div>
            <div><label class="field-label">再输一遍确认</label><input class="glass-input" type="password" name="p2" minlength="8" required /></div>
          </div>
          <button type="submit" class="glass-btn accent" style="margin-top:10px;">生成并下载加密备份 (.wplat)</button>
        </form>
        <div class="detail-section">
          <h4>方式二：明文 JSON 导出</h4>
          <p style="font-size:12px;color:var(--warning);margin:0 0 10px;">明文文件「谁拿到谁都能看」，含你的睡眠、服药、生理期和 Key 配置，请妥善保管。</p>
          <button type="button" class="glass-btn" data-action="export-plain">我已知晓风险，导出明文 JSON</button>
        </div>
      `;
      return;
    }

    if (activeModal === 'daily-poster') {
      const pulse = D.computeDailyPulse(state);
      const sp = D.buildSleepPlan(state.sleep, state);
      const brief = D.buildDailyAiBrief(state);
      const moodKey = (state.moods && state.moods[today]) || 'calm';
      const moodLabels = { calm: '😌 平静', energy: '⚡ 元气', focus: '🔥 专注', sleepy: '😴 犯困', low: '🌧 低落' };
      titleWrap.innerHTML = `${iconChipHtml('star', '#6B57D6')}<div><div style="font-size:16px;font-weight:750;">今日液态玻璃复盘胶囊</div><div style="font-size:12px;color:var(--text-secondary);">${today} · 自动生成</div></div>`;
      body.innerHTML = `
        <div class="detail-section" style="text-align:center;">
          <canvas id="daily-poster-canvas" width="760" height="520" class="poster-preview"></canvas>
          <div style="display:flex;justify-content:center;gap:10px;margin-top:14px;flex-wrap:wrap;">
            <button type="button" class="glass-btn accent" data-action="save-poster">保存复盘卡片 (PNG)</button>
            <button type="button" class="glass-btn" data-action="open-zen">进入心流专注 ›</button>
          </div>
        </div>
      `;
      animateDailyPoster(pulse, sp, brief, moodLabels[moodKey] || '😌 平静');
      return;
    }

    if (activeModal === 'demo-options') {
      titleWrap.innerHTML = `${iconChipHtml('game', '#8A6BA8')}<div><div style="font-size:16px;font-weight:750;">演示数据与重置</div></div>`;
      body.innerHTML = `
        <div class="detail-section">
          <h4>体验完整演示数据</h4>
          <p style="font-size:12.5px;color:var(--text-secondary);margin:0 0 10px;">如果你自己清空或改乱了数据，可以随时重置为一组饱满的示例日常记录。</p>
          <button type="button" class="glass-btn accent" data-action="load-demo">恢复默认演示数据</button>
        </div>
        <div class="detail-section">
          <h4>从零开始</h4>
          <p style="font-size:12.5px;color:var(--text-secondary);margin:0 0 10px;">清空所有任务、记录、药品、课表与衣橱，仅保留你的页面配置。</p>
          <button type="button" class="glass-btn" style="color:var(--danger);" data-action="clear-all-data">清空全部业务数据</button>
        </div>
      `;
    }
  }

  /* ---------- 全局快捷指令面板 (Ctrl+K) ---------- */
  function openCmd() {
    $('#cmd-backdrop').classList.remove('hidden');
    const input = $('#cmd-input');
    input.value = '';
    renderCmdList('');
    setTimeout(() => input.focus(), 20);
  }

  function closeCmd() {
    $('#cmd-backdrop').classList.add('hidden');
  }

  function renderCmdList(query) {
    const q = (query || '').trim();
    const list = $('#cmd-list');
    const items = [];
    if (q) {
      items.push(`<button type="button" class="cmd-item" data-cmd-add-task="${esc(q)}">${iconChipHtml('check', '#4C8C7A')}<div><div style="font-weight:700;font-size:13.5px;">快添今日待办：「${esc(q)}」</div><div style="font-size:11.5px;color:var(--text-tertiary);">按 Enter 立即加入事项清单</div></div></button>`);
      items.push(`<button type="button" class="cmd-item" data-cmd-ask-ai="${esc(q)}">${iconChipHtml('star', '#6B57D6')}<div><div style="font-weight:700;font-size:13.5px;">直接问小智：「${esc(q)}」</div><div style="font-size:11.5px;color:var(--text-tertiary);">跳转到小智对话并发送</div></div></button>`);
    }
    for (const m of D.MODULE_REGISTRY) {
      if (!q || m.name.includes(q) || m.id.includes(q.toLowerCase())) {
        items.push(`<button type="button" class="cmd-item" data-cmd-module="${m.id}">${iconChipHtml(m.icon, m.color)}<div><div style="font-weight:650;font-size:13.5px;">打开「${esc(m.name)}」模块</div><div style="font-size:11.5px;color:var(--text-tertiary);">查看详情、历史或记录数据</div></div></button>`);
      }
    }
    list.innerHTML = items.join('');
  }

  /* ---------- 下载辅助 ---------- */
  function downloadFile(filename, content) {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- 图片缩略（拍衣橱照片，压到 240px 存 localStorage） ---------- */
  /* ---------- 懒加载 SheetJS（仅 Excel 导入时按需拉取） ---------- */
  function loadXlsx() {
    return new Promise((resolve, reject) => {
      if (window.XLSX) return resolve();
      const s = document.createElement('script');
      // 离线优先使用随包本地资源；本地缺失时才回退 CDN（保留旧环境兼容）
      s.src = 'vendor/xlsx.full.min.js';
      s.onload = () => resolve();
      s.onerror = () => {
        const s2 = document.createElement('script');
        s2.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
        s2.onload = () => resolve();
        s2.onerror = () => reject(new Error('Excel 解析库加载失败，请检查网络'));
        document.head.appendChild(s2);
      };
      document.head.appendChild(s);
    });
  }

  // 课表导出为 XLSX（离线本地 SheetJS；供备份/在 Excel 中查看）
  function exportCourseXlsx() {
    const wdLabels = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    return loadXlsx().then(() => {
      const slots = (state.work && Array.isArray(state.work.slots)) ? state.work.slots : [];
      const rows = [['课程名称', '星期', '开始节', '结束节', '教师', '地点', '周数']];
      slots.forEach(s => {
        rows.push([
          String(s.name || ''), wdLabels[Number(s.weekday) || 1] || '', Number(s.startPeriod) || 1, Number(s.endPeriod) || 1,
          String(s.teacher || ''), String(s.location || ''), String(s.weeks || ''),
        ]);
      });
      const ws = window.XLSX.utils.aoa_to_sheet(rows);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, '课程表');
      const out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = '课程表.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      window.__wrLastXlsxExport = { name: '课程表.xlsx', bytes: out.byteLength || out.length || 0, rows: rows.length - 1, at: Date.now() };
      toast('已导出课表 Excel（课程表.xlsx）');
      return window.__wrLastXlsxExport;
    }).catch(err => { toast('导出失败：' + (err && err.message ? err.message : 'Excel 库加载失败')); throw err; });
  }
  window.__wrExportCourseXlsx = exportCourseXlsx;

  /* ---------- 课表文本 → 解析并导入（CSV/TXT 与 Excel 共用） ---------- */
  function importCoursesFromText(text, sourceLabel) {
    const r = D.parseCourseText(text);
    const box = $('#course-import-result');
    const ta = $('#course-import-text');
    if (ta) ta.value = text;
    if (r.drafts.length === 0) {
      if (box) box.innerHTML = '❌ 一条都没读出来' + (r.errors.length ? '：<br/>' + r.errors.slice(0, 5).map(esc).join('<br/>') : '');
      toast('没有识别出课程');
      return;
    }
    const added = [];
    for (const d of r.drafts) {
      const dup = state.work.slots.some(s => s.name === d.name && s.weekday === d.weekday && s.startPeriod === d.startPeriod && s.endPeriod === d.endPeriod);
      if (!dup) { state.work.slots.push({ id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), ...d }); added.push(d); }
    }
    commit(); renderModalContent();
    if (box) box.innerHTML = '✅ 已从' + sourceLabel + '导入 ' + added.length + ' 条课程';
    toast(sourceLabel + '导入完成：' + added.length + ' 条');
  }

  function fileToThumb(file, max = 240) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = () => reject(new Error('图片解码失败'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('读取失败'));
      reader.readAsDataURL(file);
    });
  }

  /* ---------- 历史趋势柱状图（SVG） ---------- */
  function historyBarSvg(points, color) {
    const W = 264, H = 96, padT = 10, padB = 16;
    const max = Math.max(1, ...points.map(p => p.value || 0));
    const bw = (W - 10) / points.length;
    const bars = points.map((p, i) => {
      const h = Math.max(2, ((p.value || 0) / max) * (H - padT - padB));
      const x = 5 + i * bw + bw * 0.2;
      const y = H - padB - h;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${color}" opacity="${p.value ? 0.88 : 0.18}"/>
        <text x="${(x + bw * 0.3).toFixed(1)}" y="${H - padB + 12}" font-size="8.5" text-anchor="middle" fill="#98a1b3">${esc(p.label)}</text>`;
    }).join('');
    return `<svg width="100%" viewBox="0 0 ${W} ${H}" style="max-width:320px;display:block;">${bars}</svg>`;
  }

  /* ---------- 全局事件委托 ---------- */
  function bindEvents() {
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target && e.target.closest ? e.target.closest('#wr-today-focus[data-home-focus-act]') : null;
      if (card && e.target === card) {
        e.preventDefault();
        openHomeFocusItem(card.dataset.homeFocusAct, card.dataset.homeFocusId || '');
      }
    });
    // Dock Tab 切换
    $$('.dock-item').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('#theme-toggle-btn').addEventListener('click', () => {
      const order = ['auto', 'light', 'dark'];
      const next = order[(order.indexOf(state.theme) + 1) % order.length];
      state.theme = next;
      applyTheme();
      playTone('pop');
      commit();
      toast(next === 'auto' ? '已开启昼夜天光自动流转' : next === 'dark' ? '已切至深空极光主题' : '已切至浅色液态玻璃');
    });

    const soundBtn = $('#sound-toggle-btn');
    if (soundBtn) {
      soundBtn.addEventListener('click', () => {
        state.soundEnabled = !state.soundEnabled;
        applyTheme();
        D.saveState(state);
        if (state.soundEnabled) playTone('pet');
        toast(state.soundEnabled ? '已开启液态水滴微音效' : '已静音');
      });
    }

    $('#demo-reset-btn').addEventListener('click', () => openModal('demo-options'));
    $('#open-cmd-btn').addEventListener('click', openCmd);
    $('#modal-close-btn').addEventListener('click', closeModal);
    $('#modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'modal-backdrop') closeModal(); });
    $('#cmd-backdrop').addEventListener('click', (e) => { if (e.target.id === 'cmd-backdrop') closeCmd(); });

    $('#cmd-input').addEventListener('input', (e) => renderCmdList(e.target.value));
    $('#cmd-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.value.trim()) {
        e.preventDefault();
        addQuickTask(e.target.value.trim());
        closeCmd();
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCmd();
      } else if (e.key === 'Escape') {
        closeCmd();
        closeModal();
        const zenEl = $('#zen-backdrop');
        if (zenEl && !zenEl.classList.contains('hidden')) closeZenFocus();
      }
    });

    // 心流护幕：在稳定容器 #zen-backdrop 上做单次事件委托。
    // 护幕按钮不在 #pet-root 内，原先只挂在 #pet-root 的 [data-pet-act] 委托收不到这里的点击。
    const zenBackdrop = $('#zen-backdrop');
    if (zenBackdrop) {
      zenBackdrop.addEventListener('click', (e) => {
        const t = e.target;
        if (!t || !t.closest) return;
        if (t.closest('[data-pet-act="pomo"]')) {
          e.preventDefault();
          e.stopPropagation();
          togglePomodoro();
          return;
        }
        if (t.closest('[data-zen-act="return-focus-space"]')) {
          e.preventDefault();
          e.stopPropagation();
          closeZenFocus();
          const bridge = window.__wrWorkbenchBridge;
          if (bridge && typeof bridge.openFocus === 'function') bridge.openFocus();
        }
      });
    }

    // 统一点击委托
    document.addEventListener('click', async (e) => {
      const today = D.todayKey();

      // DemandPlanEngine：快捷胶囊 / 反馈胶囊（统一入口）
      const engQuickBtn = e.target.closest('[data-engine-quick]');
      if (engQuickBtn) {
        const module = engQuickBtn.dataset.module;
        const text = engQuickBtn.dataset.engineQuick || '';
        const inp = document.getElementById('engine-input-' + module);
        if (inp && !module.startsWith('custom')) inp.value = text;
        await engineGenerate(module, text, {});
        return;
      }
      const custQuickBtn = e.target.closest('[data-custom-quick]');
      if (custQuickBtn) {
        const cm = state.customModules.find(c => c.id === custQuickBtn.dataset.cmid);
        if (cm) {
          const inp = document.getElementById('custom-goal-input');
          if (inp) inp.value = custQuickBtn.dataset.customQuick || '';
          await customRegenerate(cm, custQuickBtn.dataset.customQuick || '');
        }
        return;
      }
      const engFbBtn = e.target.closest('[data-engine-feedback]');
      if (engFbBtn) {
        const fbText = engFbBtn.dataset.engineFeedback || '';
        const cmid = engFbBtn.dataset.cmid;
        if (cmid) {
          const cm = state.customModules.find(c => c.id === cmid);
          if (cm) await customApplyEngineFeedback(cm, fbText);
        } else {
          await engineApplyFeedback(engFbBtn.dataset.module, fbText, {});
        }
        return;
      }

      // 空白区域点击扩散极光水波纹 + 收起桌宠菜单
      if (!e.target.closest('#pet-root')) {
        if (petUi.menuOpen) { petUi.menuOpen = false; renderPet(); }
        if (!e.target.closest('.glass-card, button, input, textarea, select, a')) {
          fxApi.ripple(e.clientX, e.clientY);
        }
      }

      // 3D 卡片翻面
      const flipBtn = e.target.closest('[data-flip-card]');
      if (flipBtn) {
        const id = flipBtn.dataset.flipCard;
        if (flippedCards.has(id)) flippedCards.delete(id);
        else flippedCards.add(id);
        playTone('pop');
        const wrap = flipBtn.closest('.flip-wrap');
        if (wrap) wrap.classList.toggle('flipped', flippedCards.has(id));
        return;
      }

      // 今日心情胶囊
      const moodBtn = e.target.closest('[data-set-mood]');
      if (moodBtn) {
        const mk = moodBtn.dataset.setMood;
        state.moods = state.moods || {};
        state.moods[today] = mk;
        fxApi.burst(e.clientX, e.clientY, ['#6b57d6', '#38bdf8', '#f472b6']);
        playTone('pet');
        commit();
        petCelebrate('已记下你今天的状态心情，随时调整节奏 ✨');
        return;
      }

      // 首页时间轴勾选
      const tlBtn = e.target.closest('[data-tl-toggle]');
      if (tlBtn) {
        const kind = tlBtn.dataset.tlToggle;
        const refId = tlBtn.dataset.refId;
        if (kind === 'task') toggleTask(refId, e);
        if (kind === 'medicine') toggleMedicine(refId, e);
        return;
      }

      // 卡片筛选
      const filterBtn = e.target.closest('[data-filter]');
      if (filterBtn) {
        state.homeFilter = filterBtn.dataset.filter;
        commit();
        return;
      }

      // 勾选事项（记录最近交互的待办，供首页续接）
      const tRow = e.target.closest('[data-toggle-task]');
      if (tRow) { markRecentTask(tRow.dataset.toggleTask); toggleTask(tRow.dataset.toggleTask, e); return; }

      const delT = e.target.closest('[data-delete-task]');
      if (delT) {
        state.tasks = state.tasks.filter(t => t.id !== delT.dataset.deleteTask);
        commit(); renderModalContent(); return;
      }

      // 吃药打卡
      const mRow = e.target.closest('[data-toggle-med]');
      if (mRow) { toggleMedicine(mRow.dataset.toggleMed, e); return; }

      const delM = e.target.closest('[data-delete-med]');
      if (delM) {
        state.medicines = state.medicines.filter(m => m.id !== delM.dataset.deleteMed);
        commit(); renderModalContent(); return;
      }

      // 三餐打卡
      const mealBtn = e.target.closest('[data-toggle-meal]');
      if (mealBtn) {
        const key = mealBtn.dataset.toggleMeal;
        const cur = state.meals.logs[today] || { breakfast: false, lunch: false, dinner: false, note: '' };
        cur[key] = !cur[key];
        state.meals.logs[today] = cur;
        commit();
        if (activeModal === 'meals') renderModalContent();
        if (cur[key]) {
          fxApi.burst(e.clientX, e.clientY);
          playTone('celebrate');
          petCelebrate('好好吃饭，能量满格 🍚✨');
        } else {
          playTone('pop');
        }
        toast(cur[key] ? '三餐打卡 +1' : '已取消该餐打卡');
        return;
      }

      const mealGoal = e.target.closest('[data-meal-goal]');
      if (mealGoal) {
        state.meals.prefs = state.meals.prefs || {};
        state.meals.prefs.goal = mealGoal.dataset.mealGoal;
        commit(); renderModalContent(); return;
      }
      const mealAllergy = e.target.closest('[data-meal-allergy]');
      if (mealAllergy) {
        state.meals.prefs = state.meals.prefs || {};
        const a = mealAllergy.dataset.mealAllergy;
        const list = state.meals.prefs.allergies || [];
        state.meals.prefs.allergies = list.includes(a) ? list.filter(x => x !== a) : [...list, a];
        commit(); renderModalContent(); return;
      }
      const mealFeel = e.target.closest('[data-meal-feel]');
      if (mealFeel) {
        state.meals.prefs = state.meals.prefs || {};
        state.meals.prefs.feel = mealFeel.dataset.mealFeel;
        commit(); renderModalContent(); return;
      }
      const mealSweet = e.target.closest('[data-meal-sweet]');
      if (mealSweet) {
        state.meals.prefs = state.meals.prefs || {};
        state.meals.prefs.sweetTooth = !state.meals.prefs.sweetTooth;
        commit(); renderModalContent(); return;
      }

      const fitGoal = e.target.closest('[data-fit-goal]');
      if (fitGoal) { state.fitness.prefs = state.fitness.prefs || {}; state.fitness.prefs.goal = fitGoal.dataset.fitGoal; commit(); renderModalContent(); return; }
      const fitFocus = e.target.closest('[data-fit-focus]');
      if (fitFocus) { state.fitness.prefs = state.fitness.prefs || {}; state.fitness.prefs.focus = fitFocus.dataset.fitFocus; commit(); renderModalContent(); return; }
      const fitEquip = e.target.closest('[data-fit-equipment]');
      if (fitEquip) { state.fitness.prefs = state.fitness.prefs || {}; state.fitness.prefs.equipment = fitEquip.dataset.fitEquipment; commit(); renderModalContent(); return; }
      const fitFeel = e.target.closest('[data-fit-feel]');
      if (fitFeel) { state.fitness.prefs = state.fitness.prefs || {}; state.fitness.prefs.feel = fitFeel.dataset.fitFeel; commit(); renderModalContent(); return; }
      const fitQuiet = e.target.closest('[data-fit-quiet]');
      if (fitQuiet) { state.fitness.prefs = state.fitness.prefs || {}; state.fitness.prefs.quiet = !state.fitness.prefs.quiet; commit(); renderModalContent(); return; }

      const fitGroup = e.target.closest('[data-fitness-group]');
      if (fitGroup) {
        fitnessSearch.group = fitGroup.dataset.fitnessGroup;
        renderModalContent(); return;
      }

      // 备忘操作
      const m2t = e.target.closest('[data-memo-to-task]');
      if (m2t) {
        const memo = state.memos.find(m => m.id === m2t.dataset.memoToTask);
        if (memo) {
          const det = D.detectMemoTime(memo.content);
          const memoNewTaskId = 't_' + Date.now();
          state.tasks.unshift({
            id: memoNewTaskId,
            title: memo.title || memo.content.slice(0, 20),
            category: 'life',
            priority: 1,
            done: false,
            dueAt: det ? det.iso : null,
          });
          markRecentTask(memoNewTaskId);
          commit();
          if (activeModal) renderModalContent();
          toast('已将备忘转为今日事项并加入时间轴');
        }
        return;
      }

      const pinMemo = e.target.closest('[data-pin-memo]');
      if (pinMemo) {
        const mm = state.memos.find(x => x.id === pinMemo.dataset.pinMemo);
        if (mm) { mm.pinned = !mm.pinned; commit(); renderModalContent(); }
        return;
      }

      const delMemo = e.target.closest('[data-delete-memo]');
      if (delMemo) {
        state.memos = state.memos.filter(x => x.id !== delMemo.dataset.deleteMemo);
        commit(); renderModalContent(); return;
      }

      const delCourse = e.target.closest('[data-delete-course]');
      if (delCourse) {
        state.work.slots = state.work.slots.filter(s => s.id !== delCourse.dataset.deleteCourse);
        commit(); renderModalContent(); return;
      }

      const delWardrobe = e.target.closest('[data-delete-wardrobe]');
      if (delWardrobe) {
        state.wardrobe.items = state.wardrobe.items.filter(w => w.id !== delWardrobe.dataset.deleteWardrobe);
        commit(); renderModalContent(); return;
      }

      const wardrobeStyle = e.target.closest('[data-wardrobe-style]');
      if (wardrobeStyle) {
        if (String(state.wardrobe.prefs?.note || '').trim()) return; // 自由输入模式下禁用
        state.wardrobe.prefs = state.wardrobe.prefs || {};
        state.wardrobe.prefs.style = wardrobeStyle.dataset.wardrobeStyle;
        commit(); renderModalContent(); return;
      }

      const setTheme = e.target.closest('[data-set-theme]');
      if (setTheme) {
        state.theme = setTheme.dataset.setTheme;
        applyTheme(); commit(); renderModalContent();
        const t = D.THEME_OPTIONS.find(x => x.key === state.theme);
        toast(`已切换「${t ? t.label : state.theme}」主题`);
        return;
      }

      const setOcc = e.target.closest('[data-set-occupation]');
      if (setOcc) {
        const id = setOcc.dataset.setOccupation;
        applyOccupation(id);
        const preset = D.getOccupationPreset(id);
        if (activeModal === 'occupation-onboarding' || activeModal === 'occupation-switch') closeModal();
        else if (activeModal) renderModalContent();
        renderAll();
        toast(`已切换为「${preset.name}」：首页模块与建议已更新，历史记录保留`);
        return;
      }

      const setGender = e.target.closest('[data-set-gender]');
      if (setGender) {
        state.gender = setGender.dataset.setGender === 'male' ? 'male' : 'female';
        D.saveState(state);
        if (activeModal) renderModalContent();
        renderAll();
        toast(`已设置为「${state.gender === 'male' ? '男' : '女'}」，健身/运动推荐已按性别调整`);
        return;
      }

      const viewRun = e.target.closest('[data-view-run]');
      if (viewRun) {
        runTracker.viewRunId = viewRun.dataset.viewRun;
        renderModalContent();
        return;
      }

      const quickEnt = e.target.closest('[data-quick-ent]');
      if (quickEnt) {
        state.entertainment.logs[today] = { activity: quickEnt.dataset.quickEnt, note: '轻松愉快' };
        commit(); renderModalContent(); toast('已记录今日休闲活动'); return;
      }

      const entMood = e.target.closest('[data-ent-mood]');
      if (entMood) {
        state.entertainment.prefs = state.entertainment.prefs || {};
        state.entertainment.prefs.mood = entMood.dataset.entMood;
        commit(); renderModalContent(); return;
      }

      const sportType = e.target.closest('[data-sport-type]');
      if (sportType) { state.sports.prefs = state.sports.prefs || {}; state.sports.prefs.type = sportType.dataset.sportType; commit(); renderModalContent(); return; }
      const sportVenue = e.target.closest('[data-sport-venue]');
      if (sportVenue) { state.sports.prefs = state.sports.prefs || {}; state.sports.prefs.venue = sportVenue.dataset.sportVenue; commit(); renderModalContent(); return; }
      const sportFeel = e.target.closest('[data-sport-feel]');
      if (sportFeel) { state.sports.prefs = state.sports.prefs || {}; state.sports.prefs.feel = sportFeel.dataset.sportFeel; commit(); renderModalContent(); return; }

      // 自定义模块：点建议自动填入记录框
      const fillRec = e.target.closest('[data-fill-record]');
      if (fillRec) {
        const inp = $('#custom-record-text');
        if (inp) {
          const cur = inp.value.trim();
          const add = fillRec.dataset.fillRecord || '';
          inp.value = cur ? (cur.includes(add) ? cur : cur + '；' + add) : add;
          inp.focus();
          try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {}
        }
        return;
      }

      // 自定义模块：勾选/取消任务
      const customTaskBtn = e.target.closest('[data-toggle-custom-task]');
      if (customTaskBtn) {
        const cm = state.customModules.find(c => c.id === customTaskBtn.dataset.toggleCustomTask);
        if (cm) {
          const idx = Number(customTaskBtn.dataset.taskIndex);
          cm.taskDone = cm.taskDone || {};
          cm.taskDone[today] = cm.taskDone[today] || {};
          cm.taskDone[today][idx] = !cm.taskDone[today][idx];
          const planT = ensureCustomPlan(cm);
          const tasksT = Array.isArray(planT.tasks) ? planT.tasks : [];
          const allDone = tasksT.length > 0 && tasksT.every((_, i) => cm.taskDone[today][i]);
          cm.checkIns = cm.checkIns || {};
          cm.checkIns[today] = allDone;
          D.saveState(state);
          renderModalContent();
          renderAll();
          if (cm.taskDone[today][idx]) {
            fxApi.burst(e.clientX, e.clientY);
            playTone('pop');
            toast(allDone ? '今日任务全部完成 🎉' : `已完成「${tasksT[idx] && tasksT[idx].title || '任务'}」`);
          }
        }
        return;
      }

      // 自定义模块：保存今日记录
      const saveRec = e.target.closest('[data-save-custom-record]');
      if (saveRec) {
        const cm = state.customModules.find(c => c.id === saveRec.dataset.saveCustomRecord);
        if (!cm) return;
        const text = ($('#custom-record-text') && $('#custom-record-text').value || '').trim();
        const note = ($('#custom-record-note') && $('#custom-record-note').value || '').trim();
        const costEl = $('#custom-record-cost');
        const cost = costEl && costEl.value !== '' ? Number(costEl.value) : null;
        if (!text) { toast('先写一句今天做了什么吧（也可以点上方任意一条建议）'); return; }
        cm.records = cm.records || {};
        cm.records[today] = { text, note, cost, at: new Date().toISOString() };
        cm.checkIns = cm.checkIns || {};
        cm.checkIns[today] = true;
        commit();
        if (activeModal) renderModalContent();
        fxApi.burst(e.clientX, e.clientY);
        playTone('celebrate');
        toast(`已记录「${cm.name}」今天的内容 ✅`);
        return;
      }

      // 自定义模块打卡与删除
      const togCm = e.target.closest('[data-toggle-custom]');
      if (togCm) {
        const cm = state.customModules.find(c => c.id === togCm.dataset.toggleCustom);
        if (cm) {
          cm.checkIns = cm.checkIns || {};
          cm.checkIns[today] = !cm.checkIns[today];
          commit();
          if (activeModal) renderModalContent();
          if (cm.checkIns[today]) {
            fxApi.burst(e.clientX, e.clientY);
            playTone('celebrate');
            petCelebrate(`「${cm.name}」打卡成功，稳步养成好习惯！`);
          }
          toast(cm.checkIns[today] ? `「${cm.name}」今日已打卡` : '已取消今日打卡');
        }
        return;
      }

      const delCm = e.target.closest('[data-delete-custom]');
      if (delCm) {
        var delTarget = (state.customModules || []).find(function (c) { return c && String(c.id) === String(delCm.dataset.deleteCustom); });
        var delName = delTarget ? delTarget.name : '这个模块';
        if (!window.confirm('确定删除自定义模块「' + delName + '」吗？\n\n删除后会移除该模块及其打卡/记录历史，无法恢复；如果只想隐藏入口，请取消后使用隐藏功能。')) return;
        state.customModules = state.customModules.filter(c => c.id !== delCm.dataset.deleteCustom);
        try {
          var hArr = JSON.parse(localStorage.getItem('wisdom_hidden_modules_v1') || '[]');
          if (Array.isArray(hArr)) localStorage.setItem('wisdom_hidden_modules_v1', JSON.stringify(hArr.filter(function (x) { return x !== ('custom:' + delCm.dataset.deleteCustom); })));
        } catch (_) {}
        closeModal(); commit(); toast('已删除自定义模块'); return;
      }

      // 模块开关 & 排序
      const togMod = e.target.closest('[data-toggle-module]');
      if (togMod) {
        const id = togMod.dataset.toggleModule;
        state.enabledModules[id] = !state.enabledModules[id];
        commit(); return;
      }

      const moveMod = e.target.closest('[data-move-module]');
      if (moveMod) {
        const id = moveMod.dataset.moveModule;
        const dir = Number(moveMod.dataset.dir);
        const idx = state.moduleOrder.indexOf(id);
        const target = idx + dir;
        if (idx >= 0 && target >= 0 && target < state.moduleOrder.length) {
          [state.moduleOrder[idx], state.moduleOrder[target]] = [state.moduleOrder[target], state.moduleOrder[idx]];
          if (Array.isArray(state.cardOrder)) {
            const ci = state.cardOrder.indexOf(id);
            if (ci >= 0) {
              let j = ci + dir;
              while (j >= 0 && j < state.cardOrder.length && String(state.cardOrder[j]).startsWith('preset:')) j += dir;
              if (j >= 0 && j < state.cardOrder.length) {
                [state.cardOrder[ci], state.cardOrder[j]] = [state.cardOrder[j], state.cardOrder[ci]];
              }
            }
          }
          commit();
        }
        return;
      }

      // AI 快捷提问
      const aiPromptBtn = e.target.closest('[data-ai-prompt]');
      if (aiPromptBtn) { sendAiMessage(aiPromptBtn.dataset.aiPrompt); return; }

      // 指令面板按钮
      const cmdAdd = e.target.closest('[data-cmd-add-task]');
      if (cmdAdd) { addQuickTask(cmdAdd.dataset.cmdAddTask); closeCmd(); return; }

      const cmdAi = e.target.closest('[data-cmd-ask-ai]');
      if (cmdAi) { closeCmd(); switchTab('ai'); sendAiMessage(cmdAi.dataset.cmdAskAi); return; }

      const cmdMod = e.target.closest('[data-cmd-module]');
      if (cmdMod) { closeCmd(); openModal(cmdMod.dataset.cmdModule); return; }

      // task-009：首页「今天先做」主按钮 / 整行点击 / 回顾页入口与记录定位
      const homeFocusBtn = e.target.closest('[data-home-focus-act]');
      if (homeFocusBtn) {
        e.preventDefault();
        openHomeFocusItem(homeFocusBtn.dataset.homeFocusAct, homeFocusBtn.dataset.homeFocusId || '');
        return;
      }
      const reviewOpenBtn = e.target.closest('[data-review-open]');
      if (reviewOpenBtn) {
        e.preventDefault();
        openReviewSection(reviewOpenBtn.dataset.reviewOpen, reviewOpenBtn);
        return;
      }
      const reviewTaskBtn = e.target.closest('[data-review-open-task]');
      if (reviewTaskBtn) {
        e.preventDefault();
        try { if (window.__wrTasksApi && typeof window.__wrTasksApi.openTask === 'function') window.__wrTasksApi.openTask(reviewTaskBtn.dataset.reviewOpenTask); } catch (_) {}
        return;
      }
      const reviewLocateBtn = e.target.closest('[data-review-locate]');
      if (reviewLocateBtn) {
        e.preventDefault();
        const parts = String(reviewLocateBtn.dataset.reviewLocate || '').split(':');
        locateReviewEntry(parts[0] || '', parts.slice(1).join(':'), reviewLocateBtn);
        return;
      }

      // 通用动作
      const actEl = e.target.closest('[data-action]');
      if (actEl) {
        const act = actEl.dataset.action;
        if (act === 'engine-generate') {
          const module = actEl.dataset.module;
          if (module && module !== 'custom') {
            const inp = document.getElementById('engine-input-' + module);
            const text = (inp && inp.value || '').trim();
            if (!text && !(D.DemandPlanEngine.PlanCache.get(engineKey(module)))) { toast('先输入一句话需求，或用上面的快捷胶囊'); return; }
            await engineGenerate(module, text, {});
          }
          return;
        }
        if (act === 'engine-task-toggle') {
          const module = actEl.dataset.module;
          const idx = Number(actEl.dataset.index);
          if (!Number.isNaN(idx)) engineToggleTask(module, idx, {});
          return;
        }
        if (act === 'engine-feedback-send') {
          const module = actEl.dataset.module;
          const inp = document.getElementById('engine-feedback-input-' + module);
          const text = (inp && inp.value || '').trim();
          if (!text) { toast('先输入想怎么调整，比如「今天太累」或「只要15分钟」'); return; }
          if (actEl.dataset.cmid) {
            const cm = state.customModules.find(c => c.id === actEl.dataset.cmid);
            if (cm) await customApplyEngineFeedback(cm, text);
          } else {
            await engineApplyFeedback(module, text, {});
          }
          return;
        }
        if (act === 'engine-alt') {
          if (actEl.dataset.cmid) {
            const cm = state.customModules.find(c => c.id === actEl.dataset.cmid);
            if (cm) await customAltUnified(cm);
          } else {
            await engineAltBuiltin(actEl.dataset.module, {});
          }
          return;
        }
        if (act === 'engine-checkin') {
          engineCheckin(actEl.dataset.module, {});
          return;
        }
        if (act === 'open-quick-capture') {
          if (typeof window.__wrOpenQuickCapture === 'function') window.__wrOpenQuickCapture(actEl);
          else toast('快记还在加载，请稍后再试');
          return;
        }
        if (act === 'go-review') { switchTab('review'); return; }
        if (act === 'toggle-home-review-entry') { window.__wrToggleHomeReviewEntry && window.__wrToggleHomeReviewEntry(); return; }
        if (act === 'toggle-home-continue') { window.__wrToggleHomeContinueSetting && window.__wrToggleHomeContinueSetting(); return; }
        if (act === 'go-ai') switchTab('ai');
        if (act === 'go-settings') switchTab('settings');
        if (act === 'toggle-reorder') { reorderMode = !reorderMode; renderToday(); }
        if (act === 'toggle-theme') {
          const list = D.THEME_OPTIONS;
          const idx = list.findIndex(t => t.key === state.theme);
          const next = list[(idx + 1 + list.length) % list.length];
          state.theme = next.key;
          applyTheme(); commit();
          toast(`已切换「${next.label} · ${next.desc}」主题`);
        }
        if (act === 'apply-prefs') {
          const g = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
          const clamp = (v, lo, hi, d) => { const n = Number(v); return (v == null || v === '' || Number.isNaN(n)) ? d : Math.max(lo, Math.min(hi, n)); };
          if (activeModal === 'meals') {
            state.meals.prefs = state.meals.prefs || {};
            const p = g('meal-people'); if (p != null) state.meals.prefs.people = clamp(p, 1, 10, 1);
            const m = g('meal-minutes'); if (m != null) state.meals.prefs.minutes = clamp(m, 5, 120, 30);
            const ing = g('meal-ingredients'); if (ing != null) state.meals.prefs.ingredients = ing;
          }
          if (activeModal === 'fitness') {
            state.fitness.prefs = state.fitness.prefs || {};
            const m = g('fit-minutes'); if (m != null) state.fitness.prefs.minutes = clamp(m, 5, 120, 15);
            const n = g('fit-note'); if (n != null) state.fitness.prefs.note = n;
          }
          if (activeModal === 'wardrobe') {
            state.wardrobe.prefs = state.wardrobe.prefs || {};
            const n = g('wardrobe-note'); if (n != null) state.wardrobe.prefs.note = n;
          }
          if (activeModal === 'entertainment') {
            state.entertainment.prefs = state.entertainment.prefs || {};
            const m = g('ent-minutes'); if (m != null) state.entertainment.prefs.minutes = clamp(m, 5, 240, 30);
            const n = g('ent-note'); if (n != null) state.entertainment.prefs.note = n;
          }
          if (activeModal === 'sports') {
            state.sports.prefs = state.sports.prefs || {};
            const m = g('sport-minutes'); if (m != null) state.sports.prefs.minutes = clamp(m, 5, 240, 30);
            const n = g('sport-note'); if (n != null) state.sports.prefs.note = n;
          }
          if (activeModal === 'meals') {
            const p = state.meals.prefs || {};
            const gLabel = { fatLoss: '减脂', muscle: '增肌', shape: '塑形', maintain: '维持均衡' }[p.goal] || '维持均衡';
            const feelTxt = p.feel === 'period' ? ' 生理期' : p.feel === 'tired' ? ' 疲惫' : p.feel === 'cold' ? ' 感冒' : '';
            const allergyTxt = (p.allergies || []).map(a => a === '乳糖' ? '乳糖不耐' : (a + '过敏')).join(' ');
            const demand = [gLabel, (p.minutes || 20) + '分钟', p.ingredients || '', allergyTxt, feelTxt].filter(Boolean).join(' ').trim();
            await engineGenerate('meals', demand, {});
            return;
          }
          if (activeModal === 'fitness') {
            const p = state.fitness.prefs || {};
            const gLabel = { fatLoss: '减脂', muscle: '增肌', shape: '塑形' }[p.goal] || '塑形';
            const fLabel = (D.FITNESS_FOCUSES.find(x => x.key === p.focus) || {}).label || '';
            const eqLabel = (D.FITNESS_EQUIPMENTS.find(x => x.key === p.equipment) || {}).label || '';
            const lvLabel = (D.FITNESS_LEVELS.find(x => x.key === p.level) || {}).label || '';
            const feelTxt = p.feel === 'tired' ? ' 今天太累' : p.feel === 'sore' ? ' 酸痛' : '';
            const demand = [p.note || '', gLabel, fLabel && fLabel !== '全身' ? fLabel : '', (p.minutes || 15) + '分钟', eqLabel, lvLabel, p.quiet ? '只要室内 不吵' : '', feelTxt].filter(Boolean).join(' ').trim();
            await engineGenerate('fitness', demand, {});
            return;
          }
          commit(); renderModalContent();
          toast('已按你的输入更新方案 ✅');
        }
        if (act === 'skip-occupation') {
          applyOccupation('office');
          closeModal();
          renderAll();
          toast('已跳过，默认使用「上班族」模板，可在「我的」里随时更改');
        }
        if (act === 'go-modules') switchTab('modules');
        if (act === 'custom-occ-generate') {
          const cmid = (e.target.closest('[data-cmid]') || {}).dataset?.cmid;
          const cm = state.customModules.find(c => c.id === cmid);
          if (cm) {
            const oldPlan = ensureCustomPlan(cm);
            const inputs = {};
            (cm.inputFields || []).forEach(f => {
              const el = document.getElementById('occ-input-' + f.key);
              if (el) inputs[f.key] = String(el.value || '').trim();
            });
            const res = D.generateOccupationModulePlan(cm.occupationId, cm.presetId, inputs);
            if (res && res.plan) {
              const ctx0 = D.DemandPlanEngine.ContextResolver(state);
              let parsedOverride;
              if (cm.presetId === 'prepare_lesson') {
                parsedOverride = D.DemandPlanEngine.IntentParser('lesson', cm.goalInput || '', inputs, state, ctx0);
                parsedOverride.raw = cm.goalInput || [inputs.grade, inputs.subject, inputs.topic, inputs.minutes ? inputs.minutes + '分钟' : '', inputs.method].filter(Boolean).join(' ');
              } else {
                parsedOverride = D.DemandPlanEngine.IntentParser('custom', cm.goalInput || cm.name, { domain: cm.occupationId || '', moduleId: cm.presetId }, state, ctx0);
                parsedOverride.domain = cm.occupationId || '';
              }
              const demand = parsedOverride.raw || cm.goalInput || [inputs.grade, inputs.subject, inputs.topic].filter(Boolean).join(' ') || cm.name;
              const lessonInputs = cm.presetId === 'prepare_lesson' ? {
                grade: res.inputs.grade, subject: res.inputs.subject, topic: res.inputs.topic,
                minutes: res.inputs.minutes, method: res.inputs.method, level: res.inputs.level,
              } : null;
              await engineFinalizeCustom(cm, demand, res.plan, { parsedOverride, moduleInputs: res.inputs, lessonInputs });
              const kw = String(inputs.topic || inputs.keyword || inputs.direction || '').trim();
              if (oldPlan.lookup && kw) {
                cm.lookupKeyword = kw;
                cm.lookupKeywords = Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : [];
                if (!cm.lookupKeywords.some(x => (typeof x === 'string' ? x : x.text) === kw)) cm.lookupKeywords.unshift({ text: kw, at: D.todayKey() });
                D.saveState(state);
                renderModalContent(); renderAll();
              }
            } else {
              toast('该模块暂不支持输入生成，已保留默认方案');
            }
          }
          return;
        }
        if (act === 'custom-lookup-save') {
          const cmid = (e.target.closest('[data-cmid]') || {}).dataset?.cmid;
          const cm = state.customModules.find(c => c.id === cmid);
          if (cm) {
            const inp = document.getElementById('custom-lookup-keyword');
            const kw = ((inp && inp.value) || '').trim();
            if (!kw) { toast('先输入检索关键词'); return; }
            patchLookupPlanWithKeyword(cm, kw, kw);
            renderModalContent(); renderAll();
            toast(`已保存关键词「${kw}」并更新今日检索计划`);
          }
          return;
        }
        if (act === 'custom-lookup-copy') {
          const cmid = (e.target.closest('[data-cmid]') || {}).dataset?.cmid;
          const cm = state.customModules.find(c => c.id === cmid);
          if (cm) {
            const inp = document.getElementById('custom-lookup-keyword');
            const kw = ((inp && inp.value) || cm.lookupKeyword || '').trim();
            if (!kw) { toast('先输入检索关键词'); return; }
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(kw).then(() => toast('已复制关键词，可粘贴到数据库站内搜索')).catch(() => toast('复制失败，请手动选择复制'));
            } else { toast('当前浏览器不支持自动复制，请手动复制'); }
          }
          return;
        }
        if (act === 'custom-lookup-open') {
          const btn = e.target.closest('[data-cmid]');
          const cmid = btn && btn.dataset.cmid;
          const idx = Number(btn && btn.dataset.entryIndex);
          const cm = state.customModules.find(c => c.id === cmid);
          if (cm && cm.plan && cm.plan.lookup) {
            const entry = (cm.plan.lookup.entries || [])[idx];
            if (!entry) return;
            const inp = document.getElementById('custom-lookup-keyword');
            const kw = ((inp && inp.value) || cm.lookupKeyword || '').trim();
            let url = entry.url || '';
            if (url.includes('{q}')) {
              if (!kw) { toast('先输入检索关键词再打开'); return; }
              url = url.replace('{q}', encodeURIComponent(kw));
            }
            if (kw) {
              cm.lookupKeyword = kw;
              cm.lookupKeywords = Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : [];
              if (!cm.lookupKeywords.some(x => (typeof x === 'string' ? x : x.text) === kw)) { cm.lookupKeywords.unshift({ text: kw, at: D.todayKey() }); D.saveState(state); }
            }
            window.open(url, '_blank', 'noopener,noreferrer');
            toast(`已打开「${entry.name}」，请核对官方来源`);
          }
          return;
        }
        if (act === 'custom-lookup-ai') {
          const cmid = (e.target.closest('[data-cmid]') || {}).dataset?.cmid;
          const cm = state.customModules.find(c => c.id === cmid);
          if (cm) generateLookupSummaryWithAI(cm);
          return;
        }
        if (act === 'custom-alt') {
          const cm = state.customModules.find(c => c.id === (e.target.closest('[data-cmid]') || {}).dataset?.cmid);
          if (cm) await customAltUnified(cm);
          return;
        }
        if (act === 'custom-generate-from-goal') {
          const cmid = (e.target.closest('[data-cmid]') || {}).dataset?.cmid;
          const cm = state.customModules.find(c => c.id === cmid);
          const ta = document.getElementById('custom-goal-input');
          const goalText = (ta && ta.value || '').trim();
          if (!cm) return;
          if (!goalText) { toast('先输入你的想法或目标，比如「幼儿园 让孩子们了解数字简单加法」「给仓鼠布置笼子」'); return; }
          const plan0 = ensureCustomPlan(cm);
          const keepIcon = cm.icon || plan0.icon, keepColor = cm.color || plan0.color;
          const ctx0 = D.DemandPlanEngine.ContextResolver(state);

          // 检索类职业模块：先解析对象/场景/约束，再生成检索计划（保留 lookup 元数据；不编造实时内容）
          if (plan0.lookup) {
            const occId = cm.occupationId || plan0.occupationId || state.occupationId || '';
            const specs = D.OCCUPATION_MODULE_SPECS[occId] || [];
            if (cm.presetId && occId && specs.some(x => x.moduleId === cm.presetId)) {
              const r = await customRegenerate(cm, goalText);
              const kw = String((r && r.plan && r.plan.parsed && (r.plan.parsed.topic || r.plan.parsed.keyword || r.plan.parsed.direction)) || (cm.moduleInputs && (cm.moduleInputs.topic || cm.moduleInputs.keyword || cm.moduleInputs.direction)) || extractLookupKeyword(goalText)).trim();
              if (kw) {
                cm.lookupKeyword = kw;
                cm.lookupKeywords = Array.isArray(cm.lookupKeywords) ? cm.lookupKeywords : [];
                if (!cm.lookupKeywords.some(x => (typeof x === 'string' ? x : x.text) === kw)) cm.lookupKeywords.unshift({ text: kw, at: D.todayKey() });
                D.saveState(state);
                renderModalContent(); renderAll();
                toast(`已按需求更新检索计划（关键词「${kw}」）✅`);
              }
              return;
            }
            const kw = extractLookupKeyword(goalText);
            if (patchLookupPlanWithKeyword(cm, kw, goalText)) {
              cm.goalInput = goalText;
              renderModalContent(); renderAll();
              toast(`已按需求更新检索计划（关键词「${kw}」）✅`);
            }
            return;
          }

          // 职业预置模块：统一走 DemandPlanEngine（解析 → 本地生成 → 可选 API 一次 → 缓存）
          if (plan0.presetId && plan0.occupationId) {
            await customRegenerate(cm, goalText);
            return;
          }

          // 场景规划型（旅游/求职面试/装修/搬家…）：先解析必填槽位，缺关键信息只追问缺失槽位
          if (plan0.type === 'scene' && plan0.sceneKey && plan0.sceneKey !== '通用规划') {
            const parsed = D.parseSceneGoalValues(plan0.sceneKey, goalText);
            const merged = Object.assign({}, plan0.sceneValues || {}, parsed);
            const slots = plan0.slots || [];
            const missing = slots.filter(sl => sl.required && !String(merged[sl.key] || '').trim());
            if (missing.length) {
              const partial = {};
              Object.keys(merged).forEach(k => { if (merged[k]) partial[k] = merged[k]; });
              const tempPlan = D.buildCustomModulePlan({ name: cm.name, category: plan0.sceneKey, extra: plan0.extra || '', userGoal: goalText, prompts: partial });
              tempPlan.icon = keepIcon; tempPlan.color = keepColor;
              cm.plan = tempPlan; cm.category = tempPlan.category; cm.goalInput = goalText;
              D.saveState(state);
              renderModalContent(); renderAll();
              toast('还需要填写：' + missing.map(sl => sl.label.replace(/（.*?）/g, '').replace(/[？?！!。]+$/g, '')).join('、'));
              return;
            }
            const newPlan = D.buildCustomModulePlan({ name: cm.name, category: plan0.sceneKey, extra: plan0.extra || '', userGoal: goalText, prompts: merged });
            newPlan.icon = keepIcon; newPlan.color = keepColor;
            await engineFinalizeCustom(cm, goalText, newPlan, {});
            return;
          }

          // 日常习惯 / 未知词 / 小宠等：统一本地规则生成（+ 可选 DeepSeek 一次生成并缓存）
          const local = customLocalPlanFor(cm, goalText, {});
          if (!local) { toast('暂时无法生成方案，请换一种说法'); return; }
          local.plan.icon = local.plan.icon || keepIcon;
          local.plan.color = local.plan.color || keepColor;
          await engineFinalizeCustom(cm, goalText, local.plan, {
            parsedOverride: local.parsedOverride || D.DemandPlanEngine.IntentParser('custom', goalText, {}, state, ctx0),
            moduleInputs: local.inputs,
          });
          return;
        }
        if (act === 'custom-plan-generate') {
          const cm = state.customModules.find(c => c.id === (e.target.closest('[data-cmid]') || {}).dataset?.cmid);
          if (cm) {
            const plan0 = ensureCustomPlan(cm);
            const values = {};
            (plan0.slots || []).forEach(sl => {
              const el = document.getElementById('custom-slot-' + sl.key);
              if (el) values[sl.key] = String(el.value || '').trim();
            });
            const missing = (plan0.slots || []).filter(sl => sl.required && !values[sl.key]);
            if (missing.length) {
              toast('请先填写：' + missing.map(sl => sl.label.replace(/（.*?）/g, '')).join('、'));
              return;
            }
            const newPlan = D.buildCustomModulePlan({
              name: cm.name,
              category: plan0.sceneKey || cm.category || 'auto',
              extra: plan0.extra || '',
              userGoal: Object.values(values).filter(Boolean).join(' '),
              prompts: values,
            });
            newPlan.icon = plan0.icon || newPlan.icon;
            newPlan.color = plan0.color || newPlan.color;
            const demand = Object.values(values).filter(Boolean).join(' ') || cm.name;
            await engineFinalizeCustom(cm, demand, newPlan, {});
          }
          return;
        }
        if (act === 'custom-ai') {
          const cm = state.customModules.find(c => c.id === (e.target.closest('[data-cmid]') || {}).dataset?.cmid);
          if (cm) enhanceCustomPlanWithAI(cm);
        }
        if (act === 'open-run') openModal('run');
        if (act === 'run-start') startRun(false);
        if (act === 'run-sim') startRun(true);
        if (act === 'run-pause') toggleRunPause();
        if (act === 'run-finish') finishRun();
        if (act === 'run-poster') {
          const snap = getRunSnapshot();
          if (!snap || (!snap.points || !snap.points.length)) { toast('先完成一次跑步再生成海报吧'); return; }
          downloadRunPoster(snap);
        }
        if (act === 'run-share') {
          const snap = getRunSnapshot();
          if (!snap || (!snap.points || !snap.points.length)) { toast('先完成一次跑步再分享吧'); return; }
          shareRunPoster(snap);
        }
        if (act === 'open-poster') openModal('daily-poster');
        if (act === 'save-poster') {
          const cvs = $('#daily-poster-canvas');
          if (cvs && cvs.toDataURL) {
            // 保存前重绘最终帧，避免截到动画中间状态
            try {
              const dd = D.computeDailyPulse(state);
              const ssp = D.buildSleepPlan(state.sleep, state);
              const bbrief = D.buildDailyAiBrief(state);
              const mk = (state.moods && state.moods[today]) || 'calm';
              const ml = { calm: '😌 平静', energy: '⚡ 元气', focus: '🔥 专注', sleepy: '😴 犯困', low: '🌧 低落' };
              cancelDailyPosterAnim();
              drawPosterCanvas(dd, ssp, bbrief, ml[mk] || '😌 平静', 1);
            } catch (_) {}
            const a = document.createElement('a');
            a.href = cvs.toDataURL('image/png');
            a.download = `wisdom-recap-${today}.png`;
            a.click();
            toast('已保存今日复盘海报 PNG');
          }
        }
        if (act === 'sync-real-weather') {
          toast('正在定位与同步实时气象…');
          const applyWeather = async (lat, lon, cityHint) => {
            try {
              const realW = await D.fetchRealWeather(lat, lon);
              const cityName = cityHint || await D.reverseGeocodeCity(lat, lon);
              if (cityName) realW.city = cityName;
              state.weather = realW;
              commit();
              if (activeModal === 'weather') renderModalContent();
              petCelebrate(`已同步真实天气：${realW.temperature}°C ${realW.condition} 🌤`);
              toast('真实天气已更新' + (cityName ? ' · ' + cityName : ''));
            } catch (err) {
              try {
                if (!state.weather) state.weather = {};
                state.weather.lastSyncError = String((err && err.message) || '网络不可用');
                state.weather.lastSyncFailedAt = new Date().toISOString();
                commit();
                if (activeModal === 'weather') renderModalContent();
              } catch (_) {}
              toast('同步天气失败，已保留上次天气数据：' + ((err && err.message) || '网络不可用'));
            }
          };
          if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => applyWeather(pos.coords.latitude, pos.coords.longitude),
              async () => {
                const ip = await D.ipLocation();
                if (ip) applyWeather(ip.lat, ip.lon, ip.city);
                else toast('定位失败，可在下方手动修改城市与实况');
              },
              { timeout: 8000 }
            );
          } else {
            const ip = await D.ipLocation();
            if (ip) applyWeather(ip.lat, ip.lon, ip.city);
            else toast('当前浏览器不支持定位，可在下方手动修改实况');
          }
        }
        if (act === 'clear-wardrobe-photo') { wardrobePhoto = null; renderModalContent(); }
        if (act === 'week-prev') { state.work.weekNumber = Math.max(1, (state.work.weekNumber || 1) - 1); commit(); renderModalContent(); }
        if (act === 'week-next') { state.work.weekNumber = (state.work.weekNumber || 1) + 1; commit(); renderModalContent(); }

        if (act === 'export-course-xlsx') {
          try { await exportCourseXlsx(); } catch (_) {}
          return;
        }
        if (act === 'import-course-text') {
          const ta = $('#course-import-text');
          const text = ta ? ta.value : '';
          if (!text.trim()) { toast('先粘贴课表文本再解析'); return; }
          const r = D.parseCourseText(text);
          const box = $('#course-import-result');
          if (r.drafts.length === 0) {
            if (box) box.innerHTML = '❌ 一条都没读出来' + (r.errors.length ? '：<br/>' + r.errors.slice(0, 5).map(esc).join('<br/>') : '');
            toast('没有识别出课程');
            return;
          }
          const added = [];
          for (const d of r.drafts) {
            const dup = state.work.slots.some(s => s.name === d.name && s.weekday === d.weekday && s.startPeriod === d.startPeriod && s.endPeriod === d.endPeriod);
            if (!dup) { state.work.slots.push({ id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), ...d }); added.push(d); }
          }
          const dupCount = r.drafts.length - added.length;
          commit(); renderModalContent();
          if (box) box.innerHTML = '✅ 已导入 ' + added.length + ' 条' + (dupCount ? '，跳过重复 ' + dupCount + ' 条' : '') + (r.errors.length ? '<br/>⚠️ 另有 ' + r.errors.length + ' 行没读懂：' + r.errors.slice(0, 3).map(esc).join('；') : '');
          toast('课表导入完成：' + added.length + ' 条');
        }

        if (act === 'gen-periods') {
          const first = D.timeToMinutes(($('#period-first') || {}).value);
          const minutes = Number(($('#period-minutes') || {}).value || 45);
          const breakM = Number(($('#period-break') || {}).value || 10);
          const count = Number(($('#period-count') || {}).value || 8);
          if (first == null) { toast('第一节上课时间写法不对，例如 08:00'); return; }
          const gen = D.generateSchedule(first, minutes, breakM, count);
          const editor = $('#period-editor');
          if (editor) editor.innerHTML = gen.starts.map((s, i) => `<div class="period-row"><span>第${i + 1}节</span><input class="glass-input" data-period-start="${i}" value="${D.minutesToTime(s)}" /></div>`).join('');
          toast('已按参数铺满节次，检查后点「保存作息」');
        }

        if (act === 'save-periods') {
          const minutes = Number(($('#period-minutes') || {}).value || 45);
          const inputs = $$('#period-editor [data-period-start]');
          const starts = inputs.map(inp => D.timeToMinutes(inp.value));
          if (starts.some(s => s == null)) { toast('有节次时间写法不对，例如 08:00'); return; }
          const check = D.checkPeriods(starts, minutes);
          if (check.blocking.length) { toast('作息有问题：' + check.blocking[0]); return; }
          const beyond = D.coursesBeyond(state.work.slots, starts.length);
          state.work.periodStarts = starts.map(s => D.minutesToTime(s));
          state.work.periodMinutes = minutes;
          commit(); renderModalContent();
          if (check.warnings.length) toast('已保存（提示：' + check.warnings[0] + '）');
          else if (beyond.length) toast('已保存，但注意：' + beyond[0] + ' 超出新作息节数');
          else toast('作息已保存');
        }

        if (act === 'toggle-notify') {
          if (typeof Notification === 'undefined') { toast('当前环境不支持桌面通知'); return; }
          if (!state.notificationsEnabled) {
            const perm = await Notification.requestPermission();
            if (perm === 'granted') {
              state.notificationsEnabled = true;
              new Notification('个人智慧平台 · 提醒已开启', { body: '小智会在专注结束或重要计划节点提醒你 ~' });
              commit(); toast('已开启桌面提醒');
            } else {
              toast('通知权限未授予');
            }
          } else {
            state.notificationsEnabled = false;
            commit(); toast('已关闭桌面提醒');
          }
        }
        if (act === 'open-zen') openZenFocus();
        if (act === 'close-zen') closeZenFocus();
        if (act === 'toggle-rain-noise') toggleAmbientRain();
        if (act === 'open-breath') openBreathingOrb();
        if (act === 'close-breath') closeBreathingOrb();
        if (act === 'log-breath') {
          state.entertainment.logs[today] = { activity: '4-7-8 呼吸冥想放松', note: `完成 ${breathState.cycles + 1} 轮呼吸` };
          closeBreathingOrb();
          commit();
          petCelebrate('呼吸平稳下来了，精神状态 +10% 🫧');
          toast('已记录本次呼吸放松');
        }
        if (act === 'edit-name') {
          const name = prompt('修改首页问候称呼：', state.userName);
          if (name && name.trim()) { state.userName = name.trim(); commit(); toast('称呼已更新'); }
        }
        if (act === 'quick-add-task') openModal('tasks');
        if (act === 'cycle-meal') { state.meals.variant = (state.meals.variant + 1) % D.MEAL_PLANS.length; commit(); toast('已切换今日食谱方案'); }
        if (act === 'cycle-fitness') { state.fitness.variant = (state.fitness.variant + 1) % D.FITNESS_VARIANTS.length; commit(); toast('已切换今日训练方案'); }
        if (act === 'cycle-outfit') { state.wardrobe.variant = (state.wardrobe.variant || 0) + 1; commit(); if (activeModal) renderModalContent(); toast('已为你换一套穿搭'); }
        if (act === 'cycle-sleep-ritual') { state.sleep.variant = (state.sleep.variant || 0) + 1; commit(); renderModalContent(); }
        if (act === 'reanalyze-screen-sleep') {
          analyzeScreenSleepNow(false);
          toast('已重新分析屏幕记录');
        }
        if (act === 'clear-screen-events') {
          const ss = ensureScreenSleep();
          ss.events = [];
          ss.sessions = [];
          D.saveState(state);
          renderModalContent();
          toast('已清空屏幕亮灭记录');
        }
        if (act === 'new-custom-module') openModal('new-custom');
        if (act === 'clear-ai') { state.aiMessages = state.aiMessages.slice(0, 1); commit(); toast('已清空对话历史'); }
        if (act === 'trigger-import') $('#backup-file-input').click();
        if (act === 'export-plain') {
          downloadFile(`wisdom-backup-${today}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), app: 'wisdom_platform', data: state }, null, 2));
          toast('已导出明文 JSON 备份');
        }
        if (act === 'load-demo') { state = D.createDemoState(); try { D.DemandPlanEngine.PlanCache.clear(); } catch (_) {} applyTheme(); closeModal(); commit(); toast('已恢复完整演示数据'); }
        if (act === 'clear-all-data') {
          if (confirm('确定清空全部业务数据吗？此操作无法撤销。')) {
            state = D.createEmptyState(); try { D.DemandPlanEngine.PlanCache.clear(); } catch (_) {} closeModal(); commit(); toast('已清空业务数据');
          }
        }
        if (act === 'toggle-fitness-timer') {
          if (fitnessTimer.running) {
            clearInterval(fitnessTimer.interval);
            fitnessTimer.interval = null;
            fitnessTimer.running = false;
            renderModalContent();
          } else {
            fitnessTimer.running = true;
            fitnessTimer.interval = setInterval(() => {
              fitnessTimer.seconds += 1;
              const clk = $('#fitness-timer-clock');
              if (clk) {
                clk.textContent = `${String(Math.floor(fitnessTimer.seconds / 60)).padStart(2, '0')}:${String(fitnessTimer.seconds % 60).padStart(2, '0')}`;
              }
            }, 1000);
            renderModalContent();
          }
        }
        if (act === 'finish-fitness') {
          if (fitnessTimer.interval) { clearInterval(fitnessTimer.interval); fitnessTimer.interval = null; fitnessTimer.running = false; }
          const fEntry = D.DemandPlanEngine.PlanCache.get('engine:fitness');
          const recPlan = D.buildFitnessRecommendation(state.fitness.prefs || {}, state.gender, state).plan;
          const usedPlan = (fEntry && fEntry.plan) || recPlan;
          const planMins = parseInt((usedPlan.parsed && usedPlan.parsed.minutes), 10) || usedPlan.minutes || recPlan.minutes || 15;
          const mins = Math.max(1, Math.round(fitnessTimer.seconds / 60) || planMins);
          const gentlePlan = !!(usedPlan.parsed && (usedPlan.parsed.gentle || usedPlan.parsed.feel === 'tired'));
          const kcalM = (usedPlan.metrics && usedPlan.metrics.items || []).find(m => m.label === '预计消耗');
          const calories = kcalM ? (parseInt(String(kcalM.value).replace(/[^\d]/g, ''), 10) || 60) : (usedPlan.calories || recPlan.calories || 120);
          const intensity = gentlePlan ? '低' : ((usedPlan.parsed && usedPlan.parsed.goal === 'muscle') ? '中高' : (usedPlan.intensity || recPlan.intensity || '中等'));
          state.fitness.logs[today] = { done: true, minutes: mins, calories, intensity };
          fitnessTimer.seconds = 0;
          commit(); renderModalContent();
          fxApi.burst(e.clientX, e.clientY);
          playTone('celebrate');
          petCelebrate(`练完 ${mins} 分钟，多巴胺拉满 💪🔥`);
          toast(`训练完成！已记录 ${mins} 分钟（${intensity}强度）`);
        }
        return;
      }

      // 打开模块详情抽屉
      const modalTrigger = e.target.closest('[data-open-modal]');
      if (modalTrigger) {
        openModal(modalTrigger.dataset.openModal, modalTrigger);
      }
    });

    // 表单提交委托
    document.addEventListener('submit', async (e) => {
      const form = e.target;
      const today = D.todayKey();

      if (form.id === 'ai-chat-form') {
        e.preventDefault();
        if (aiSending) return;
        const inp = $('#ai-chat-input');
        const txt = (inp ? inp.value : '').trim();
        if (!txt) return;
        aiDraft = txt;
        aiSending = true;
        try {
          const sent = await sendAiMessage(txt);
          // 云端失败回退本地或发送异常时保留输入草稿，便于直接重试；正常本地/云端回复后才清空
          if (sent && sent.fallback) {
            aiDraft = txt;
            const cur = $('#ai-chat-input'); if (cur) cur.value = txt;
            toast('云端请求失败，已转本地回答；草稿已保留，可重试');
          } else {
            if (aiDraft === txt) aiDraft = '';
            const cur = $('#ai-chat-input'); if (cur) cur.value = aiDraft;
          }
        } catch (err) {
          aiDraft = txt;
          const cur = $('#ai-chat-input'); if (cur) cur.value = txt;
          toast('发送失败，草稿已保留，可重试');
        } finally {
          aiSending = false;
        }
        return;
      }

      if (form.id === 'weather-edit-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.weather.city = String(fd.get('city') || state.weather.city).trim();
        state.weather.condition = String(fd.get('condition') || state.weather.condition).trim();
        const tempRaw = fd.get('temp');
        state.weather.temperature = tempRaw !== null && String(tempRaw).trim() !== '' ? Number(tempRaw) : state.weather.temperature;
        const precipRaw = fd.get('precip');
        state.weather.precip = precipRaw !== null && String(precipRaw).trim() !== '' ? Number(precipRaw) : state.weather.precip;
        state.weather.source = 'manual';
        state.weather.sourceLabel = '手动更新（非实时）';
        state.weather.updatedAt = new Date().toISOString();
        state.weather.lastSyncError = '';
        commit(); if (activeModal === 'weather') renderModalContent(); toast('天气实况已更新（手动数据，非实时）');
        return;
      }

      if (form.id === 'sleep-form') {
        e.preventDefault();
        const fd = new FormData(form);
        const bed = String(fd.get('bedTime') || '').trim();
        const wake = String(fd.get('wakeTime') || '').trim();
        state.sleep.logs[today] = Object.assign({}, state.sleep.logs[today], {
          hours: Number(fd.get('hours')),
          wakeTime: wake,
          bedTime: bed,
        });
        if (bed) state.sleep.bedTime = bed;
        if (wake) state.sleep.wakeTime = wake;
        state.sleep.targetHours = Number(fd.get('target')) || 8;
        engineRefreshLocal('sleep');
        commit(); renderModalContent(); toast('睡眠记录与作息已保存');
        return;
      }

      if (form.id === 'task-add-form') {
        e.preventDefault();
        const fd = new FormData(form);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;
        const dueTime = String(fd.get('dueTime') || '').trim();
        let dueAt = null;
        if (dueTime) {
          const [h, m] = dueTime.split(':').map(Number);
          const d = new Date(); d.setHours(h, m, 0, 0);
          dueAt = d.toISOString();
        }
        const newTaskId = 't_' + Date.now();
        state.tasks.unshift({
          id: newTaskId,
          title,
          category: String(fd.get('category') || 'life'),
          priority: Number(fd.get('priority') || 2),
          done: false,
          dueAt,
        });
        markRecentTask(newTaskId);
        commit(); renderModalContent(); toast('已添加新事项');
        return;
      }

      if (form.id === 'med-add-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.medicines.push({
          id: 'med_' + Date.now(),
          name: String(fd.get('name')).trim(),
          dose: String(fd.get('dose') || '').trim(),
          time: String(fd.get('time') || '08:00'),
          takenDates: {},
        });
        commit(); renderModalContent(); toast('已添加常备药');
        return;
      }

      if (form.id === 'memo-add-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.memos.unshift({
          id: 'm_' + Date.now(),
          title: String(fd.get('title') || '').trim(),
          content: String(fd.get('content') || '').trim(),
          pinned: false,
          updatedAt: new Date().toISOString(),
        });
        commit(); renderModalContent(); toast('备忘已保存');
        return;
      }

      if (form.id === 'course-add-form') {
        e.preventDefault();
        const fd = new FormData(form);
        const name = String(fd.get('name')).trim();
        const weeksRaw = String(fd.get('weeks') || '').trim();
        const weeks = D.parseWeeks(weeksRaw);
        if (weeks.isEmpty || weeks.badTokens.length) { toast('周数写法看不懂，示例：1-16 或 1-5,7-11单'); return; }
        state.work.slots.push({
          id: 'c_' + Date.now(),
          name,
          teacher: String(fd.get('teacher') || '').trim(),
          location: String(fd.get('location') || '').trim(),
          weekday: Number(fd.get('weekday') || 1),
          startPeriod: Number(fd.get('start') || 1),
          endPeriod: Number(fd.get('end') || 2),
          color: D.colorForCourse(name),
          weeks: weeks.canonical,
        });
        commit(); renderModalContent(); toast('课程已加入课表');
        return;
      }

      if (form.id === 'wardrobe-add-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.wardrobe.items.push({
          id: 'w_' + Date.now(),
          name: String(fd.get('name')).trim(),
          category: String(fd.get('category') || 'top'),
          style: String(fd.get('style') || '') || null,
          color: String(fd.get('color') || '百搭'),
          colorHex: '#D8DDE6',
          warmth: Number(fd.get('warmth') || 3),
          wearCount: 0,
          image: wardrobePhoto || null,
        });
        wardrobePhoto = null;
        commit(); renderModalContent(); toast('已收入衣橱');
        return;
      }

      if (form.id === 'period-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.period.lastStartDate = String(fd.get('startDate'));
        state.period.cycleLength = Number(fd.get('cycleLength') || 28);
        engineRefreshLocal('period');
        commit(); renderModalContent(); toast('生理期记录已更新');
        return;
      }

      if (form.id === 'ent-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.entertainment.logs[today] = {
          activity: String(fd.get('activity')).trim(),
          note: String(fd.get('note') || '').trim(),
        };
        commit(); renderModalContent(); toast('已记录今日放松');
        return;
      }

      if (form.id === 'sport-log-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.sports.logs[today] = {
          activity: String(fd.get('activity')).trim(),
          minutes: Number(fd.get('minutes') || 0) || null,
          note: String(fd.get('note') || '').trim(),
        };
        commit(); renderModalContent(); toast('已记录今日运动');
        return;
      }

      if (form.id === 'custom-add-form') {
        e.preventDefault();
        const fd = new FormData(form);
        const name = String(fd.get('name')).trim();
        if (!name) { toast('请先填写模块名称'); return; }
        const category = String(fd.get('category') || 'auto');
        const extra = String(fd.get('extra') || '').trim();
        const tpl = D.findCustomModuleTemplate(name);
        const plan = D.buildCustomModulePlan({ name, category, extra, userGoal: extra || name });
        const chosenIcon = String(fd.get('icon') || 'star');
        const chosenColor = String(fd.get('color') || '#0E7490');
        const cm = {
          id: 'cm_' + Date.now(),
          name,
          // 图标/颜色：优先使用类别模板（如宠物/学习/用药…），否则沿用可选配置
          icon: plan.icon || (tpl ? tpl.icon : chosenIcon),
          color: plan.color || (tpl ? tpl.color : chosenColor),
          category: plan.category,
          tplId: tpl ? tpl.id : null,
          goalInput: extra || '',
          plan,
          checkIns: {},
          records: {},
          taskDone: {},
        };
        state.customModules.push(cm);
        // 写本地缓存（配置了 DeepSeek 时仅在创建时生成一次；失败保留本地方案）
        await engineFinalizeCustom(cm, extra || name, plan, { noRender: true, silent: true, noAI: true });
        closeModal(); commit();
        toast(`已创建「${name}」：${(cm.plan && (cm.plan.conclusion || cm.plan.cardConclusion)) || plan.conclusion}`);
        return;
      }

      if (form.id === 'ai-settings-form') {
        e.preventDefault();
        const fd = new FormData(form);
        state.aiConfig.mode = String(fd.get('mode') || 'local');
        state.aiConfig.baseUrl = String(fd.get('baseUrl') || '').trim();
        state.aiConfig.model = String(fd.get('model') || '').trim();
        state.aiConfig.apiKey = String(fd.get('apiKey') || '').trim();
        state.aiConfig.includeContext = !!fd.get('includeContext');
        state.aiConfig.includePeriod = !!fd.get('includePeriod');
        closeModal(); commit(); toast('小智配置已保存');
        return;
      }

      if (form.id === 'export-enc-form') {
        e.preventDefault();
        const fd = new FormData(form);
        const p1 = String(fd.get('p1') || '');
        const p2 = String(fd.get('p2') || '');
        if (p1.length < 8) { toast('口令至少需要 8 位'); return; }
        if (p1 !== p2) { toast('两次输入的口令不一致'); return; }
        const encrypted = await D.encryptBackup(state, p1);
        downloadFile(`wisdom-backup-${today}.wplat`, encrypted);
        closeModal();
        toast('已导出 AES-GCM 加密备份');
      }
    });

    // 文件输入统一走事件委托（course/wardrobe 输入框是动态创建的，启动时不存在）
    document.addEventListener('change', async (e) => {
      const t = e.target;
      if (!t || !t.id) return;

      if (t.id === 'meal-people') {
        state.meals.prefs = state.meals.prefs || {};
        state.meals.prefs.people = Math.max(1, Math.min(10, Number(t.value) || 1));
        commit(); renderModalContent(); return;
      }
      if (t.id === 'meal-minutes') {
        state.meals.prefs = state.meals.prefs || {};
        state.meals.prefs.minutes = Math.max(5, Math.min(120, Number(t.value) || 30));
        commit(); renderModalContent(); return;
      }
      if (t.id === 'meal-ingredients') {
        state.meals.prefs = state.meals.prefs || {};
        state.meals.prefs.ingredients = t.value;
        commit(); renderModalContent(); return;
      }
      if (t.id === 'fit-minutes') {
        state.fitness.prefs = state.fitness.prefs || {};
        state.fitness.prefs.minutes = Math.max(5, Math.min(120, Number(t.value) || 15));
        commit(); renderModalContent(); return;
      }
      if (t.id === 'fit-level') {
        state.fitness.prefs = state.fitness.prefs || {};
        state.fitness.prefs.level = t.value;
        commit(); renderModalContent(); return;
      }
      if (t.id === 'fit-note') {
        state.fitness.prefs = state.fitness.prefs || {};
        state.fitness.prefs.note = t.value;
        commit(); renderModalContent(); return;
      }
      if (t.id === 'wardrobe-note') {
        state.wardrobe.prefs = state.wardrobe.prefs || {};
        state.wardrobe.prefs.note = t.value;
        commit(); renderModalContent(); return;
      }
      if (t.id === 'ent-minutes') {
        state.entertainment.prefs = state.entertainment.prefs || {};
        state.entertainment.prefs.minutes = Math.max(5, Math.min(240, Number(t.value) || 30));
        commit(); renderModalContent(); return;
      }
      if (t.id === 'ent-note') {
        state.entertainment.prefs = state.entertainment.prefs || {};
        state.entertainment.prefs.note = t.value;
        commit(); renderModalContent(); return;
      }
      if (t.id === 'sport-minutes') {
        state.sports.prefs = state.sports.prefs || {};
        state.sports.prefs.minutes = Math.max(5, Math.min(240, Number(t.value) || 30));
        commit(); renderModalContent(); return;
      }
      if (t.id === 'sport-note') {
        state.sports.prefs = state.sports.prefs || {};
        state.sports.prefs.note = t.value;
        commit(); renderModalContent(); return;
      }

      if (t.id === 'course-file-input') {
        const file = t.files?.[0];
        t.value = '';
        if (!file) return;
        const text = await file.text();
        importCoursesFromText(text, '文件');
        return;
      }

      if (t.id === 'course-excel-input') {
        const file = t.files?.[0];
        t.value = '';
        if (!file) return;
        toast('正在解析 Excel…');
        try {
          await loadXlsx();
          const buf = await file.arrayBuffer();
          const wb = window.XLSX.read(buf, { type: 'array' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const csv = window.XLSX.utils.sheet_to_csv(ws);
          importCoursesFromText(csv, 'Excel');
        } catch (err) {
          toast('Excel 导入失败：' + (err.message || '文件无法解析'));
        }
        return;
      }

      if (t.id === 'wardrobe-photo-input') {
        const file = t.files?.[0];
        t.value = '';
        if (!file) return;
        try {
          wardrobePhoto = await fileToThumb(file, 240);
          if (activeModal === 'wardrobe') renderModalContent();
          toast('照片已就绪，填写信息后点「收入衣橱」');
        } catch (_) {
          toast('读取图片失败');
        }
        return;
      }

      if (t.id === 'backup-file-input') {
        const file = t.files?.[0];
        t.value = '';
        if (!file) return;
        const text = await file.text();
        try {
          const parsed = JSON.parse(text);
          let restoredData = null;
          if (parsed.format === 'wisdom-platform-encrypted-v1') {
            const pwd = prompt('这是一个加密备份文件，请输入导出时设置的口令：');
            if (!pwd) return;
            restoredData = await D.decryptBackup(text, pwd);
          } else if (parsed.data && parsed.app === 'wisdom_platform') {
            restoredData = parsed.data;
          } else {
            throw new Error('未能识别的备份格式');
          }
          if (!confirm('确认从备份恢复吗？这将覆盖当前浏览器中全部本地数据。')) return;
          state = Object.assign(D.createDemoState(), restoredData);
          applyTheme();
          commit();
          toast('备份恢复成功！');
        } catch (err) {
          toast('恢复失败：' + (err.message || '口令错误或文件损坏'));
        }
      }
    });

    document.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'ai-chat-input') { aiDraft = e.target.value || ''; return; }
      if (e.target && e.target.id === 'fitness-search-input') {
        fitnessSearch.q = e.target.value;
        renderModalContent();
        const inp = $('#fitness-search-input');
        if (inp) { inp.focus(); const len = inp.value.length; inp.setSelectionRange(len, len); }
      }
      if (e.target && e.target.id === 'custom-lib-search') {
        const q = (e.target.value || '').trim().toLowerCase();
        $$('#custom-lib-list .custom-lib-item').forEach(el => {
          el.style.display = !q || (el.dataset.libText || '').includes(q) ? '' : 'none';
        });
      }
    });
  }

  function addQuickTask(title) {
    const quickTaskId = 't_' + Date.now();
    state.tasks.unshift({
      id: quickTaskId,
      title,
      category: 'life',
      priority: 2,
      done: false,
      dueAt: null,
    });
    markRecentTask(quickTaskId);
    commit();
    toast(`已快添待办「${title}」`);
  }

  function toggleTask(id, ev) {
    const t = state.tasks.find(x => x.id === id);
    if (!t) return;
    t.done = !t.done;
    commit();
    if (activeModal === 'tasks') renderModalContent();
    if (t.done) {
      fxApi.burst(ev?.clientX, ev?.clientY);
      playTone('celebrate');
      petCelebrate(`搞定「${t.title}」！离今日清空又近一步 ✨`, `task:${t.id}`);
    } else {
      playTone('pop');
    }
    toast(t.done ? `已完成「${t.title}」` : `已恢复「${t.title}」`);
  }

  function toggleMedicine(id, ev) {
    const today = D.todayKey();
    const med = state.medicines.find(m => m.id === id);
    if (!med) return;
    med.takenDates = med.takenDates || {};
    med.takenDates[today] = !med.takenDates[today];
    commit();
    if (activeModal === 'medicine') renderModalContent();
    if (med.takenDates[today]) {
      fxApi.burst(ev?.clientX, ev?.clientY);
      playTone('celebrate');
      petCelebrate(`乖乖吃过「${med.name}」啦，照顾好自己 💊`);
    } else {
      playTone('pop');
    }
    toast(med.takenDates[today] ? `已打卡服药：${med.name}` : `已取消服药打卡：${med.name}`);
  }

  function switchTab(tab) {
    const validTabs = ['today', 'ai', 'modules', 'review', 'settings'];
    if (validTabs.indexOf(tab) === -1) tab = 'today';
    const changed = activeTab !== tab;
    activeTab = tab;
    if (changed) playTone('pop');
    $$('.dock-item').forEach(btn => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('active', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    $$('.tab-view').forEach(sec => sec.classList.toggle('active', sec.id === `view-${tab}`));
    if (changed) window.scrollTo({ top: 0, behavior: 'smooth' });
    renderAll();
    try { if (typeof window.__wrRefreshPetYield === 'function') setTimeout(window.__wrRefreshPetYield, 80); } catch (_) {}
  }

  /* ---------- 活的「小智」液态玻璃伴生精灵控制器 ---------- */
  // 安静陪伴 / 专注 / 简洁 / 隐藏 等限制统一在此判断，场景优先级见 cloud-ext.js 的 xhSceneName
  const PET_EDITABLE_SEL = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]), textarea, select, [contenteditable="true"]';
  function petEffectiveMode() {
    try { if (typeof window.__wrPetEffectiveMode === 'function') { var ep = window.__wrPetEffectiveMode(); if (ep) return ep; } } catch (_) {}
    try { if (typeof window.__wrPetModeOverride === 'function') { var ov = window.__wrPetModeOverride(); if (ov) return ov; } } catch (_) {}
    return '';
  }
  function petQuietOff() {
    try {
      var mm = petEffectiveMode();
      if (mm === 'quiet' || mm === 'hidden') return true;
      if (mm === 'normal' || mm === 'active') return false;
    } catch (_) {}
    try { return localStorage.getItem('wisdom_xh_quiet_v1') === '0'; } catch (_) { return false; }
  }
  function petConciseOn() {
    try { return document.body.classList.contains('wr-wb-concise') || document.body.classList.contains('wb-concise'); } catch (_) { return false; }
  }
  function petFocusRunning() {
    if (pomo.running) return true;
    try { const a = readFocusSpaceActive(); if (a && a.running === true) return true; } catch (_) {}
    try {
      const root = document.getElementById('pet-root');
      if (root && root.getAttribute('data-pet-pomo') === 'running') return true;
      const pill = document.getElementById('pet-pomo-pill');
      if (pill && String(pill.textContent || '').trim()) return true;
    } catch (_) {}
    return false;
  }
  function petHasQuietSession() {
    if (pomoHasSession()) return true;
    try {
      const a = readFocusSpaceActive();
      if (a && a.running !== true && a.timeUp !== true) return true;
    } catch (_) {}
    return false;
  }
  function petIsSleeping() {
    try { if (petEffectiveMode() === 'hidden') return true; } catch (_) {}
    try { if (window.__wrModePetMode && window.__wrModePetMode() === 'hidden') return true; } catch (_) {}
    try { if (localStorage.getItem('wisdom_pet_hidden_v1') === '1') return true; } catch (_) {}
    return !!(state.pet && state.pet.hidden);
  }
  function petClearBubble() {
    if (petUi.bubbleTimer) { clearTimeout(petUi.bubbleTimer); petUi.bubbleTimer = null; }
    petUi.bubble = '';
  }
  function petBubbleAllowed(force) {
    if (petIsSleeping()) return false;
    if (petQuietOff() || petConciseOn()) return false;
    if (petFocusRunning()) return false; // 专注中不出现任何主动气泡
    if (petHasQuietSession() && !force) return false; // 专注暂停 = 安静等待
    if (!force && typeof window.__wrPetBubbleGate === 'function') { try { if (!window.__wrPetBubbleGate()) return false; } catch (_) {} }
    return true;
  }
  function petNotifyState() {
    try { document.dispatchEvent(new CustomEvent('wr:pet-state', { detail: { pomo: pomo.running ? 'running' : (pomoHasSession() ? 'paused' : 'idle') } })); } catch (_) {}
  }
  function petSay(text, duration = 4200, opts) {
    opts = opts || {};
    if (!petBubbleAllowed(!!opts.force)) return;
    try { if (typeof window.__wrPetBubbleMark === 'function') window.__wrPetBubbleMark(); } catch (_) {}
    petUi.bubble = text;
    if (petUi.bubbleTimer) clearTimeout(petUi.bubbleTimer);
    renderPet();
    petUi.bubbleTimer = setTimeout(() => {
      petUi.bubbleTimer = null;
      petUi.bubble = '';
      renderPet();
    }, duration);
  }

  function petCelebrate(text, key) {
    if (petQuietOff() || petConciseOn() || petIsSleeping()) return;
    if (petFocusRunning() || petHasQuietSession()) return;
    const now = Date.now();
    const ckey = key || ('celebrate:' + text);
    if (petUi.celebrateKey === ckey && now - petUi.celebrateAt < 2600) return;
    if (typeof window.__wrPetCelebrateGate === 'function') { try { if (!window.__wrPetCelebrateGate(ckey)) return; } catch (_) {} }
    petUi.celebrateKey = ckey;
    petUi.celebrateAt = now;
    // 交给小黑情境层：真实完成才进入庆祝态（≤2 秒）；重复/撤销/未产生新成长会被拒绝
    try {
      if (typeof window.__wrXiaoheiCelebrate === 'function') {
        if (window.__wrXiaoheiCelebrate(ckey) === false) return;
      }
    } catch (_) {}
    state.pet = state.pet || { xRatio: 0.92, yRatio: 0.76, hidden: false, energy: 82, intimacy: 15 };
    state.pet.intimacy = (state.pet.intimacy || 0) + 1;
    D.saveState(state);
    petUi.mood = 'happy';
    petSay(text, 1800, { force: true });
    if (petUi.moodTimer) clearTimeout(petUi.moodTimer);
    petUi.moodTimer = setTimeout(() => {
      petUi.moodTimer = null;
      petUi.mood = 'idle';
      renderPet();
    }, 900);
  }

  function togglePomodoro() {
    if (pomo.running) {
      clearInterval(pomo.interval);
      pomo.interval = null;
      pomo.running = false;
      pomo.paused = true;
      // 暂停回到安静等待：不主动气泡、不额外提示音，场景由状态驱动
      petClearBubble();
      renderPet();
      petNotifyState();
      if (pomo.zenOpen) renderZenCurtain();
      return;
    }
    if (pomo.remaining <= 0) pomo.remaining = POMO_TOTAL_SECONDS;
    pomo.running = true;
    pomo.paused = false;
    // 专注中无主动气泡：开始专注时收起已有气泡与菜单
    petClearBubble();
    petUi.menuOpen = false;
    pomo.interval = setInterval(() => {
      pomo.remaining -= 1;
      if (pomo.remaining <= 0) {
        clearInterval(pomo.interval);
        pomo.interval = null;
        pomo.running = false;
        pomo.paused = false;
        pomo.remaining = 25 * 60;
        playTone('celebrate');
        if (state.notificationsEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try { new Notification('🍅 25 分钟番茄专注完成！', { body: '小智提醒你：站起来喝口水休息一下 ~' }); } catch (_) {}
        }
        const root = $('#pet-root');
        if (root && root.getBoundingClientRect) {
          const r = root.getBoundingClientRect();
          fxApi.burst(r.left + 36, r.top + 36);
        }
        petCelebrate('25 分钟专注完成！站起来喝口水放松一下吧 🎉', 'pomo:' + Date.now());
        renderPet();
        petNotifyState();
        if (pomo.zenOpen) renderZenCurtain();
      } else {
        const mm = String(Math.floor(pomo.remaining / 60)).padStart(2, '0');
        const ss = String(pomo.remaining % 60).padStart(2, '0');
        const pill = $('#pet-pomo-pill');
        if (pill) pill.textContent = `🍅 ${mm}:${ss}`;
        const zenClk = $('#zen-timer-clock');
        if (zenClk) zenClk.textContent = `${mm}:${ss}`;
      }
    }, 1000);
    renderPet();
    petNotifyState();
    if (pomo.zenOpen) renderZenCurtain();
  }

  /* ---------- 心流专注护幕 + Web Audio 合成轻雨白噪音 ---------- */
  function toggleAmbientRain() {
    if (rainNoise.playing) {
      try { rainNoise.src && rainNoise.src.stop(); } catch (_) {}
      rainNoise.playing = false;
      rainNoise.src = null;
      if (pomo.zenOpen) renderZenCurtain();
      toast('已关闭雨声白噪音');
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { toast('当前浏览器不支持音频合成'); return; }
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const bufferSize = audioCtx.sampleRate * 2;
      const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const output = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.296516;
        b2 = 0.57000 * b2 + white * 1.052691;
        output[i] = (b0 + b1 + b2 + white * 0.18) * 0.04;
      }
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      const gain = audioCtx.createGain();
      gain.gain.value = 0.35;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);
      src.start();
      rainNoise = { playing: true, src, gain };
      if (pomo.zenOpen) renderZenCurtain();
      toast('已开启轻雨白噪音 🌧');
    } catch (_) {}
  }

  /* ---------- 心流护幕 ↔ 专注空间 协调：只协调计时，不写专注记录 ---------- */
  function readFocusSpaceActive() {
    try {
      const raw = localStorage.getItem(FOCUS_SPACE_ACTIVE_KEY);
      if (!raw) return null;
      const a = JSON.parse(raw);
      if (!a || typeof a !== 'object' || !a.id || !Number.isFinite(Number(a.plannedMs))) return null;
      return a;
    } catch (_) { return null; }
  }
  // 专注空间的会话仍在计时时，返回护幕前先把它按时间戳暂停，避免两份计时同时走
  function pauseFocusSpaceActive() {
    const a = readFocusSpaceActive();
    if (!a || a.running !== true) return false;
    const now = Date.now();
    const extra = a.segmentStartedAt ? Math.max(0, now - Number(a.segmentStartedAt)) : 0;
    a.accumulatedMs = Math.min(Number(a.plannedMs), Math.max(0, (Number(a.accumulatedMs) || 0) + extra));
    a.running = false;
    a.segmentStartedAt = null;
    try { localStorage.setItem(FOCUS_SPACE_ACTIVE_KEY, JSON.stringify(a)); } catch (_) {}
    return true;
  }
  function pomoHasSession() {
    return pomo.running || pomo.paused === true || (pomo.remaining > 0 && pomo.remaining < POMO_TOTAL_SECONDS);
  }
  function pomoClockText() {
    const mm = String(Math.floor(pomo.remaining / 60)).padStart(2, '0');
    const ss = String(pomo.remaining % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function renderZenCurtain() {
    const el = $('#zen-backdrop');
    if (!el) return;
    const tb = D.buildTaskBrief(state.tasks);
    const focusTask = tb.mustDo[0]?.title || '保持呼吸平稳，专注当下这一刻';
    const clock = pomoClockText();
    const paused = !pomo.running && pomoHasSession();
    const pomoLabel = pomo.running ? '⏸ 暂停专注' : (paused ? '▶ 继续专注' : '▶ 开始专注');
    const other = readFocusSpaceActive();
    const noteHtml = other ? `
        <div class="zen-other-note" role="status">
          <span>专注空间有${other.running === true ? '进行中' : '已暂停'}的专注会话；护幕不会同时计时，以免产生两份记录。</span>
          <button type="button" class="glass-btn accent" data-zen-act="return-focus-space">↩ 返回专注空间</button>
        </div>` : '';
    el.innerHTML = `
      <div class="glass-card zen-card">
        <span class="soft-tag">🎧 心流专注护幕 · 降噪模式</span>
        <div class="zen-timer" id="zen-timer-clock">${clock}</div>
        <div style="font-size:15.5px;font-weight:700;line-height:1.45;">当前聚焦：${esc(focusTask)}</div>
        ${noteHtml}
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
          <button type="button" class="glass-btn accent" data-pet-act="pomo">${pomoLabel}</button>
          <button type="button" class="glass-btn" data-action="toggle-rain-noise">${rainNoise.playing ? '🌧 雨声白噪音：开' : '🌧 轻雨白噪音：关'}</button>
          <button type="button" class="glass-btn" data-action="close-zen">退出护幕</button>
        </div>
      </div>
    `;
  }

  function openZenFocus(opts) {
    const force = !!(opts && opts.force);
    closeModal();
    const other = readFocusSpaceActive();
    const el = $('#zen-backdrop');
    pomo.zenOpen = true;
    if (other && !force) {
      // 另一入口已有会话：不静默重启、不丢弃，提示用户返回原会话；护幕自身若在计时则先暂停
      if (pomo.running) togglePomodoro();
      if (el) { el.classList.remove('hidden'); renderZenCurtain(); }
      return;
    }
    if (other && other.running === true) pauseFocusSpaceActive();
    if (el) el.classList.remove('hidden');
    // 仅在没有任何会话时自动开始；已暂停的会话不自动恢复（需用户点「继续专注」）
    if (!pomo.running && (!pomoHasSession() || force)) togglePomodoro();
    renderZenCurtain();
    // 护幕打开后把焦点移入主按钮（不滚动页面），便于键盘/读屏操作
    setTimeout(() => {
      try {
        const b = el && el.querySelector('[data-pet-act="pomo"]');
        if (b && el && !el.classList.contains('hidden')) b.focus({ preventScroll: true });
      } catch (_) {}
    }, 30);
  }

  function closeZenFocus() {
    const el = $('#zen-backdrop');
    const wasOpen = !!(el && !el.classList.contains('hidden'));
    pomo.zenOpen = false;
    // 雨声只属于护幕：关闭护幕（退出按钮或 Esc）时一并停止，避免浮层关闭后声音仍在后台运行
    if (rainNoise.playing) {
      try { rainNoise.src && rainNoise.src.stop(); } catch (_) {}
      rainNoise.playing = false;
      rainNoise.src = null;
      rainNoise.gain = null;
    }
    if (el) el.classList.add('hidden');
    // 退出护幕后把焦点还给小黑菜单入口（若小黑当前可见）；延后到隐藏样式生效之后，避免被浏览器焦点修正覆盖
    if (wasOpen) {
      setTimeout(() => {
        try {
          const back = document.getElementById('pet-menu-btn');
          if (back && back.isConnected && back.offsetParent !== null) back.focus({ preventScroll: true });
        } catch (_) {}
      }, 60);
    }
  }

  // 只暴露计时协调能力给「专注空间」，不触碰其记录数据
  window.__wrZenBridge = {
    isActive: () => pomoHasSession(),
    isRunning: () => pomo.running,
    label: () => `${pomo.running ? '进行中' : '已暂停'} · 剩余 ${pomoClockText()}`,
    pause: () => { if (pomo.running) togglePomodoro(); },
    returnToCurtain: () => { openZenFocus({ force: true }); },
  };

  /* ---------- 4-7-8 助眠呼吸解压引导球 ---------- */
  function renderBreathingOrb() {
    const el = $('#breath-backdrop');
    if (!el) return;
    el.innerHTML = `
      <div class="glass-card zen-card">
        <span class="soft-tag">🫧 4-7-8 节律呼吸 · 放松神经</span>
        <div class="breath-orb ${breathState.phase}" id="breath-orb-el">${esc(breathState.label)}</div>
        <div style="font-size:13px;color:var(--text-secondary);">已完成 <strong>${breathState.cycles}</strong> 轮 · 跟随光球膨胀吸气、定格屏息、缓缓收缩呼气</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
          <button type="button" class="glass-btn accent" data-action="log-breath">完成并记入今日放松</button>
          <button type="button" class="glass-btn" data-action="close-breath">收起</button>
        </div>
      </div>
    `;
  }

  function runBreathCycle() {
    if (!breathState.active) return;
    breathState.phase = 'inhale';
    breathState.label = '吸气 4 秒';
    playTone('pet');
    renderBreathingOrb();
    breathState.timer = setTimeout(() => {
      if (!breathState.active) return;
      breathState.phase = 'hold';
      breathState.label = '屏息 7 秒';
      renderBreathingOrb();
      breathState.timer = setTimeout(() => {
        if (!breathState.active) return;
        breathState.phase = 'exhale';
        breathState.label = '呼气 8 秒';
        playTone('pop');
        renderBreathingOrb();
        breathState.timer = setTimeout(() => {
          if (!breathState.active) return;
          breathState.cycles += 1;
          runBreathCycle();
        }, 8000);
      }, 7000);
    }, 4000);
  }

  function openBreathingOrb() {
    closeModal();
    breathState = { active: true, timer: null, phase: 'inhale', label: '吸气 4 秒', cycles: 0 };
    const el = $('#breath-backdrop');
    if (el) el.classList.remove('hidden');
    runBreathCycle();
  }

  function closeBreathingOrb() {
    breathState.active = false;
    if (breathState.timer) clearTimeout(breathState.timer);
    const el = $('#breath-backdrop');
    if (el) el.classList.add('hidden');
  }

  /* ---------- 今日玻璃日结海报 Canvas 绘制 ---------- */
  let posterRaf = null;
  function cancelDailyPosterAnim() { if (posterRaf) cancelAnimationFrame(posterRaf); posterRaf = null; }
  function animateDailyPoster(pulse, sp, brief, moodLabel) {
    cancelDailyPosterAnim();
    const start = performance.now();
    const dur = 1200;
    const tick = (now) => {
      if (!document.getElementById('daily-poster-canvas')) { posterRaf = null; return; }
      const tt = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - tt, 3);
      drawPosterCanvas(pulse, sp, brief, moodLabel, e);
      if (tt < 1) posterRaf = requestAnimationFrame(tick); else posterRaf = null;
    };
    posterRaf = requestAnimationFrame(tick);
  }

  function drawPosterCanvas(pulse, sp, brief, moodLabel, progress = 1) {
    const cvs = $('#daily-poster-canvas');
    if (!cvs || !cvs.getContext) return;
    const ctx = cvs.getContext('2d');
    const W = cvs.width, H = cvs.height;
    const pt = Math.max(0, Math.min(1, Number(progress) || 0));
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#eef3fb');
    g.addColorStop(0.5, '#f6efff');
    g.addColorStop(1, '#e7f8f7');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const drawBlob = (x, y, r, color) => {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, color); rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    };
    drawBlob(120, 90, 220, 'rgba(139,123,255,0.32)');
    drawBlob(650, 380, 240, 'rgba(56,189,248,0.28)');
    ctx.fillStyle = 'rgba(255,255,255,0.74)';
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(36, 36, W - 72, H - 72, 28); else ctx.rect(36, 36, W - 72, H - 72);
    ctx.fill(); ctx.stroke();

    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0e7490'; ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`个人智慧平台 · ${D.todayKey()}`, 68, 82);
    ctx.fillStyle = '#1a2130'; ctx.font = 'bold 34px sans-serif';
    ctx.fillText(`${state.userName} 的今日复盘`, 68, 130);

    // 右上进度环（弧线自绘 + 百分比滚动）
    const cx = W - 116, cy = 126, rr = 46;
    ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(14,116,144,0.12)';
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
    const pctVal = Math.round((pulse.pct || 0) * pt);
    const ringGrad = ctx.createLinearGradient(cx - rr, cy - rr, cx + rr, cy + rr);
    ringGrad.addColorStop(0, '#6b57d6'); ringGrad.addColorStop(1, '#0e7490');
    ctx.strokeStyle = ringGrad;
    if (pctVal > 0) {
      ctx.beginPath(); ctx.arc(cx, cy, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (pctVal / 100)); ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1a2130'; ctx.font = 'bold 24px sans-serif';
    ctx.fillText(`${pctVal}%`, cx, cy + 4);
    ctx.fillStyle = '#515f71'; ctx.font = '12px sans-serif';
    ctx.fillText(`${Math.round((pulse.completed || 0) * pt)}/${pulse.total || 0}`, cx, cy + 22);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#515f71'; ctx.font = 'bold 17px sans-serif';
    ctx.fillText(`今日状态：${moodLabel}    ·    综合完成度：${pctVal}% (${Math.round((pulse.completed || 0) * pt)}/${pulse.total || 0})`, 68, 176);

    const sleepVal = sp.log ? (Number(sp.log.hours) * pt).toFixed(1) + ' 小时' : '未记';
    ctx.fillStyle = '#1a2130'; ctx.font = 'bold 20px sans-serif';
    ctx.fillText(`昨晚睡眠：${sleepVal}    |    当前天气：${state.weather.temperature}°C ${state.weather.condition}`, 68, 222);

    ctx.fillStyle = '#515f71'; ctx.font = '16px sans-serif';
    const maxChars = 34;
    const lines = [];
    for (let i = 0; i < brief.length; i += maxChars) lines.push(brief.slice(i, i + maxChars));
    lines.slice(0, 3).forEach((ln, idx) => {
      const a = Math.max(0, Math.min(1, (pt - idx * 0.14) / 0.35));
      ctx.globalAlpha = a;
      ctx.fillText(ln, 68, 262 + idx * 24 + (1 - a) * 6);
      ctx.globalAlpha = 1;
    });

    // 近 7 天睡眠曲线（线条自绘，参照 /graph 风格）
    const chartX = 68, chartY = 352, chartW = W - 136, chartH = 68;
    const vals = [];
    for (let i = 6; i >= 0; i--) {
      const dk = D.addDaysKey(-i);
      const lg = state.sleep.logs[dk];
      vals.push(lg && typeof lg.hours === 'number' ? lg.hours : null);
    }
    const maxV = Math.max(8, ...vals.filter(v => v != null));
    ctx.fillStyle = '#515f71'; ctx.font = 'bold 13px sans-serif';
    ctx.fillText('近 7 天睡眠时长（小时）', chartX, chartY - 10);
    ctx.strokeStyle = 'rgba(27,33,56,0.07)'; ctx.lineWidth = 1;
    for (let gy = 0; gy <= 2; gy++) {
      const yy = chartY + chartH * gy / 2;
      ctx.beginPath(); ctx.moveTo(chartX, yy); ctx.lineTo(chartX + chartW, yy); ctx.stroke();
    }
    const stepX = chartW / (vals.length - 1);
    const pts = vals.map((v, i) => ({ x: chartX + i * stepX, y: chartY + chartH - ((v || 0) / maxV) * chartH, v }));
    const revealed = (pts.length - 1) * pt;
    ctx.strokeStyle = '#6b57d6'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    let tipX = pts[0].x, tipY = pts[0].y;
    for (let i = 1; i < pts.length; i++) {
      if (i <= revealed) { ctx.lineTo(pts[i].x, pts[i].y); tipX = pts[i].x; tipY = pts[i].y; }
      else if (i - 1 < revealed) {
        const f = revealed - (i - 1);
        tipX = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f;
        tipY = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f;
        ctx.lineTo(tipX, tipY); break;
      }
    }
    ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#6b57d6'; ctx.lineWidth = 2.5;
    pts.forEach(p => {
      if (p.x <= tipX + 0.5) { ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    });
    ctx.fillStyle = '#6b57d6';
    ctx.beginPath(); ctx.arc(tipX, tipY, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7f8a9c'; ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
    const dayLabels = [];
    for (let i = 6; i >= 0; i--) dayLabels.push(D.addDaysKey(-i).slice(5));
    dayLabels.forEach((lb, i) => { if (i <= revealed + 0.001) ctx.fillText(lb, pts[i].x, chartY + chartH + 16); });
    ctx.textAlign = 'left';

    ctx.fillStyle = '#6b57d6'; ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`✦ 小智伴生精灵 · 亲密度 ${state.pet?.intimacy || 15} · LOCAL-FIRST`, 68, H - 52);
  }

  function getPetCoords() {
    const p = state.pet || { xRatio: 0.92, yRatio: 0.76 };
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const size = p.hidden ? 48 : 90;
    const x = Math.max(12, Math.min(vw - size - 12, p.xRatio * vw));
    // 底部预留 110px：情境动作标签（-20px）+ 与底栏的安全间距，避免遮挡底栏
    const y = Math.max(70, Math.min(vh - size - 110, p.yRatio * vh));
    return { x, y, onRight: x > vw / 2 };
  }

  function petFaceSvg(eyeCls, mood) {
    const c = '#1a2130';
    let eyes;
    if (eyeCls === 'blink') {
      eyes = `<line x1="28" y1="43" x2="35" y2="43" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><line x1="49" y1="43" x2="56" y2="43" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`;
    } else if (eyeCls === 'happy-arc') {
      eyes = `<path d="M27 44 Q31.5 39 36 44" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><path d="M48 44 Q52.5 39 57 44" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`;
    } else {
      eyes = `<circle cx="31.5" cy="43" r="3.6" fill="${c}"/><circle cx="52.5" cy="43" r="3.6" fill="${c}"/><circle cx="32.8" cy="41.8" r="1.2" fill="#fff"/><circle cx="53.8" cy="41.8" r="1.2" fill="#fff"/>`;
    }
    const mouth = mood === 'eating'
      ? `<ellipse cx="42" cy="53" rx="3.6" ry="4.6" fill="${c}"/>`
      : `<path d="M38 52 Q42 56 46 52" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
    const blush = `<circle cx="25" cy="49" r="4.4" fill="#f9a8d4" opacity="0.6"/><circle cx="59" cy="49" r="4.4" fill="#f9a8d4" opacity="0.6"/>`;
    return { eyes, mouth, blush };
  }

  function petSvg(appearance, eyeCls, mood) {
    const f = petFaceSvg(eyeCls, mood);
    const { eyes, mouth, blush } = f;
    if (appearance === 'dragon') {
      return `<svg viewBox="0 0 84 84" class="pet-svg" aria-hidden="true">
        <defs><linearGradient id="pg-d" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d8e5ef"/></linearGradient></defs>
        <path d="M66 50 Q75 48 76 38" stroke="#d3e1ec" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M18 40 Q6 33 11 21 Q19 27 23 34 Z" fill="#c9dcec"/>
        <path d="M66 40 Q78 33 73 21 Q65 27 61 34 Z" fill="#c9dcec"/>
        <ellipse cx="42" cy="49" rx="27" ry="25" fill="url(#pg-d)" stroke="#e7eef5" stroke-width="1.5"/>
        <ellipse cx="42" cy="56" rx="15" ry="11" fill="#f5f9fc"/>
        <path d="M28 25 L25 11 L34 21 Z" fill="#f6c453"/>
        <path d="M56 25 L59 11 L50 21 Z" fill="#f6c453"/>
        <ellipse cx="30" cy="72" rx="7" ry="4.5" fill="#e2ebf3"/>
        <ellipse cx="54" cy="72" rx="7" ry="4.5" fill="#e2ebf3"/>
        ${eyes}${mouth}${blush}
      </svg>`;
    }
    if (appearance === 'cat') {
      return `<svg viewBox="0 0 84 84" class="pet-svg" aria-hidden="true">
        <defs><linearGradient id="pg-c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbc453"/><stop offset="1" stop-color="#f07f2a"/></linearGradient></defs>
        <path d="M18 30 L14 12 L30 24 Z" fill="#f6a83c"/><path d="M66 30 L70 12 L54 24 Z" fill="#f6a83c"/>
        <path d="M19 31 L15 15 L27 27 Z" fill="#f9b7c4"/><path d="M65 31 L69 15 L57 27 Z" fill="#f9b7c4"/>
        <ellipse cx="42" cy="50" rx="26" ry="24" fill="url(#pg-c)"/>
        <g stroke="#b56a1f" stroke-width="1.3" stroke-linecap="round" opacity="0.8">
          <line x1="8" y1="46" x2="20" y2="46"/><line x1="8" y1="52" x2="20" y2="54"/><line x1="8" y1="58" x2="20" y2="62"/>
          <line x1="76" y1="46" x2="64" y2="46"/><line x1="76" y1="52" x2="64" y2="54"/><line x1="76" y1="58" x2="64" y2="62"/>
        </g>
        <path d="M42 47 L40.5 50 L44.5 50 Z" fill="#e07a6a"/>
        ${eyes}${mouth}${blush}
      </svg>`;
    }
    if (appearance === 'dog') {
      return `<svg viewBox="0 0 84 84" class="pet-svg" aria-hidden="true">
        <defs><linearGradient id="pg-dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c99b6a"/><stop offset="1" stop-color="#a1713f"/></linearGradient></defs>
        <path d="M14 26 Q10 44 18 52 Q22 46 20 26 Z" fill="#8a5c3a"/><path d="M70 26 Q74 44 66 52 Q62 46 64 26 Z" fill="#8a5c3a"/>
        <ellipse cx="42" cy="50" rx="26" ry="24" fill="url(#pg-dg)"/>
        <ellipse cx="42" cy="56" rx="16" ry="12" fill="#f3e0c6"/>
        <circle cx="42" cy="52" r="4" fill="#5b3a22"/>
        ${eyes}${mouth}${blush}
      </svg>`;
    }
    return `<svg viewBox="0 0 84 84" class="pet-svg" aria-hidden="true">
      <defs><linearGradient id="pg-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b7bff"/><stop offset="0.55" stop-color="#38bdf8"/><stop offset="1" stop-color="#a9efe8"/></linearGradient></defs>
      <ellipse cx="42" cy="50" rx="27" ry="25" fill="url(#pg-b)"/>
      <circle cx="30" cy="38" r="8" fill="#ffffff" opacity="0.5"/>
      ${eyes}${mouth}${blush}
    </svg>`;
  }

  function renderPet() {
    const root = $('#pet-root');
    if (!root) return;
    // 拖动中不重绘：root.innerHTML 被替换会让 #pet-drag-handle 脱离文档，指针捕获随之丢失，拖拽半途中断
    if (petUi.dragging) return;
    const p = state.pet || { xRatio: 0.92, yRatio: 0.76, hidden: false, energy: 82, intimacy: 15 };
    const { x, y, onRight } = getPetCoords();
    root.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    // 供小黑情境层（cloud-ext.js）与样式读取的只读状态，不新增任何实例
    root.setAttribute('data-pet-pomo', pomo.running ? 'running' : (pomoHasSession() ? 'paused' : 'idle'));
    root.setAttribute('data-pet-quiet', petQuietOff() ? 'off' : 'on');

    // 重绘会替换整个 #pet-root 内部节点：若焦点原本在小黑内部（如护幕退出后回到菜单按钮），
    // 重绘后按 id 恢复，避免异步场景同步刷新把焦点丢给 body。
    const activeBefore = document.activeElement;
    const keepFocusId = (activeBefore && activeBefore !== root && root.contains(activeBefore) && activeBefore.id) ? activeBefore.id : '';
    const restorePetFocus = () => {
      if (!keepFocusId) return;
      const el = root.querySelector('#' + keepFocusId);
      if (el && document.activeElement !== el) {
        try { el.focus({ preventScroll: true }); } catch (_) {}
      }
    };

    if (p.hidden) {
      root.innerHTML = `<button type="button" class="pet-mini-orb" id="pet-restore-btn" title="呼唤小智桌宠">✦</button>`;
      return;
    }

    const hour = new Date().getHours();
    const wa = D.buildWeatherAdvice(state.weather);
    const pulse = D.computeDailyPulse(state);
    const evolved = pulse.pct >= 80;
    const accessory = petQuietOff() ? '' : petFocusRunning() ? '🎧' : petHasQuietSession() ? '' : evolved ? '👑' : wa.umbrella ? '☔' : (hour >= 23 || hour < 5) ? '🌙' : pulse.pct < 35 ? '💧' : '✦';
    const alignCls = onRight ? 'align-right' : 'align-left';
    const eyeCls = petUi.mood === 'happy' ? 'happy-arc' : petUi.blink ? 'blink' : '';
    const mm = String(Math.floor(pomo.remaining / 60)).padStart(2, '0');
    const ss = String(pomo.remaining % 60).padStart(2, '0');
    const showBubble = petUi.bubble && !petQuietOff() && !petConciseOn() && !petFocusRunning();

    root.innerHTML = `
      <div class="pet-stage">
        ${showBubble ? `
          <div class="pet-bubble ${alignCls}">
            <div class="pet-bubble-meta">
              <span>小智${evolved ? ' 👑进化态' : ''} · 亲密 ${p.intimacy || 15}</span>
              <span>⚡ ${p.energy || 82}%</span>
            </div>
            <div>${esc(petUi.bubble)}</div>
          </div>
        ` : ''}

        ${petUi.menuOpen ? `
          <div class="pet-menu ${alignCls}">
            <button type="button" class="pet-menu-btn" data-pet-act="feed">🍬 投喂能量糖果 (+5%)</button>
            <button type="button" class="pet-menu-btn" data-pet-act="zen">🎧 进入心流专注护幕</button>
            <button type="button" class="pet-menu-btn" data-pet-act="breath">🫧 4-7-8 呼吸解压</button>
            <button type="button" class="pet-menu-btn" data-pet-act="chat">💬 和小智聊一句</button>
            <button type="button" class="pet-menu-btn" data-pet-act="cmd">⚡ 快捷记待办</button>
            <button type="button" class="pet-menu-btn" data-pet-act="quiet">${petQuietOff() ? '🌙 开启安静陪伴' : '🔇 关闭安静陪伴'}</button>
            <div class="pet-menu-divider"></div>
            ${PET_APPEARANCES.map(a => `
              <button type="button" class="pet-menu-btn ${(p.appearance || 'blob') === a.key ? 'active' : ''}" data-pet-appearance="${a.key}">${a.emoji} 换成${a.label}</button>
            `).join('')}
            <button type="button" class="pet-menu-btn" data-pet-act="hide" style="color:var(--text-tertiary);">🫥 收起成角落光球</button>
          </div>
        ` : ''}

        <div class="pet-orb-wrap" id="pet-drag-handle" title="点我摸摸头，可拖拽停靠，也可拖入待办文字">
          ${evolved ? '<div class="pet-halo-ring"></div>' : ''}
          <div class="pet-body ${petUi.mood === 'happy' ? 'happy' : ''} ${evolved ? 'evolved' : ''}" id="pet-body">
            ${petSvg(p.appearance || 'blob', eyeCls, petUi.mood)}
            <span class="pet-accessory">${accessory}</span>
          </div>
          <button type="button" class="pet-action-dot" id="pet-menu-btn" title="更多互动玩法">⋯</button>
        </div>

        ${pomo.running ? `<div class="pet-badge-pill" id="pet-pomo-pill">🍅 ${mm}:${ss}</div>` : ''}
      </div>
    `;
    restorePetFocus();
    if (petUi.menuOpen) fitPetMenu();
    try { if (typeof window.__wrRefreshPetYield === 'function') setTimeout(window.__wrRefreshPetYield, 30); } catch (_) {}
  }

  // 小屏/横屏时把展开的小黑菜单收回视口内：超出高度则内部滚动，四周保留 8px 安全边距。
  // 用 offset* 计算未变换的布局位置，避免入场动画（sheetRise 的位移/缩放）造成测量偏差。
  function fitPetMenu() {
    const menu = document.querySelector('#pet-root .pet-menu');
    if (!menu) return;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    if (!vh || !vw) return;
    const pad = 8;
    menu.style.maxHeight = '';
    menu.style.overflowY = '';
    menu.style.transform = '';
    const stage = menu.offsetParent || menu.parentElement;
    if (!stage) return;
    let mh = menu.offsetHeight;
    if (mh > vh - pad * 2) {
      menu.style.maxHeight = Math.max(120, Math.round(vh - pad * 2)) + 'px';
      menu.style.overflowY = 'auto';
      mh = menu.offsetHeight;
    }
    const sr = stage.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const top = sr.top + menu.offsetTop;
    const left = sr.left + menu.offsetLeft;
    let dy = 0;
    let dx = 0;
    if (top < pad) dy = Math.round(pad - top);
    else if (top + mh > vh - pad) dy = Math.round((vh - pad) - (top + mh));
    if (left < pad) dx = Math.round(pad - left);
    else if (left + mw > vw - pad) dx = Math.round((vw - pad) - (left + mw));
    if (dx || dy) menu.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  function initCompanionPet() {
    const root = $('#pet-root');
    if (!root) return;
    renderPet();
    // 首次渲染完成后（下一帧）再启用位移过渡，避免首屏从左上角滑入的卡顿
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('settled')));

    // 自然眨眼定时器
    setInterval(() => {
      if (document.hidden || petUi.mood !== 'idle' || petUi.dragging || state.pet?.hidden) return;
      petUi.blink = true;
      renderPet();
      setTimeout(() => {
        petUi.blink = false;
        renderPet();
      }, 150);
    }, 4200);

    // 首次开屏 1.5 秒后友好打招呼（专注中 / 安静陪伴关闭 / 简洁模式不主动打扰）
    setTimeout(() => {
      if (!state.pet?.hidden && !petUi.bubble && petBubbleAllowed(false)) {
        petSay(D.pickPetThought(state), 4800);
      }
    }, 1500);

    // 输入时避让：键盘弹出或输入框与小黑重叠时临时隐藏小黑，避免遮挡输入与保存按钮
    function petCheckTypingOverlap() {
      try {
        const a = document.activeElement;
        const editable = !!(a && a.matches && a.matches(PET_EDITABLE_SEL));
        if (!editable) { document.body.classList.remove('wr-pet-typing'); return; }
        const vw = window.innerWidth || 1280;
        let overlap = vw <= 760;
        if (!overlap) {
          const rootEl = $('#pet-root');
          if (!rootEl || !rootEl.getBoundingClientRect) { document.body.classList.remove('wr-pet-typing'); return; }
          const ar = a.getBoundingClientRect();
          const pr = rootEl.getBoundingClientRect();
          overlap = !(ar.right < pr.left - 8 || ar.left > pr.right + 8 || ar.bottom < pr.top - 8 || ar.top > pr.bottom + 8);
        }
        document.body.classList.toggle('wr-pet-typing', overlap);
      } catch (_) {}
    }
    // 自动让位：表单/弹层打开，或小黑与关键按钮/输入框重叠时隐藏小黑与气泡，避免遮挡操作
    let petYieldRaf = 0;
    function petAnyBlockingOverlay() {
      try {
        if (document.querySelector('#modal-backdrop:not(.hidden), .wr-auth-mask, #cmd-backdrop:not(.hidden), #zen-backdrop:not(.hidden), #breath-backdrop:not(.hidden), #wr-qc-mask:not(.hidden)')) return true;
      } catch (_) {}
      return false;
    }
    function petUpdateYield() {
      try {
        if (state.pet && state.pet.hidden) { document.body.classList.remove('wr-pet-yield'); return; }
        let yieldNow = petAnyBlockingOverlay();
        if (!yieldNow) {
          const rootEl = $('#pet-root');
          if (!rootEl || !rootEl.getBoundingClientRect) { document.body.classList.remove('wr-pet-yield'); return; }
          const pr = rootEl.getBoundingClientRect();
          if (pr.width > 0 && pr.height > 0) {
            const pad = 16;
            const nodes = document.querySelectorAll('#main-stage button, #main-stage a, #main-stage input, #main-stage select, #main-stage textarea, #view-settings button, #view-settings input, #view-settings select, .dock-item');
            for (let i = 0; i < nodes.length; i++) {
              const el = nodes[i];
              if (!el || rootEl.contains(el)) continue;
              const cs = getComputedStyle(el);
              if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
              const r = el.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) continue;
              if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue;
              const overlap = !(r.right < pr.left - pad || r.left > pr.right + pad || r.bottom < pr.top - pad || r.top > pr.bottom + pad);
              if (overlap) { yieldNow = true; break; }
            }
          }
        }
        document.body.classList.toggle('wr-pet-yield', yieldNow);
      } catch (_) {}
    }
    function schedulePetYield() {
      if (petYieldRaf || document.hidden) return;
      petYieldRaf = requestAnimationFrame(() => { petYieldRaf = 0; if (!document.hidden) petUpdateYield(); });
    }
    window.__wrRefreshPetYield = schedulePetYield;
    document.addEventListener('focusin', (e) => {
      if (e.target && e.target.matches && e.target.matches(PET_EDITABLE_SEL)) setTimeout(petCheckTypingOverlap, 0);
      setTimeout(schedulePetYield, 0);
    });
    document.addEventListener('focusout', (e) => {
      if (e.target && e.target.matches && e.target.matches(PET_EDITABLE_SEL)) setTimeout(petCheckTypingOverlap, 30);
      setTimeout(schedulePetYield, 30);
    });
    window.addEventListener('scroll', schedulePetYield, { passive: true });
    document.addEventListener('click', () => setTimeout(schedulePetYield, 80), true);
    setInterval(schedulePetYield, 450);
    setTimeout(schedulePetYield, 120);

    let startX = 0, startY = 0, baseX = 0, baseY = 0, moved = false;

    root.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#pet-menu-btn, .pet-menu, #pet-restore-btn')) return;
      const handle = e.target.closest('#pet-drag-handle');
      if (!handle) return;
      const { x, y } = getPetCoords();
      startX = e.clientX;
      startY = e.clientY;
      baseX = x;
      baseY = y;
      moved = false;
      petUi.dragging = true;
      root.classList.add('dragging');
      if (handle.setPointerCapture) handle.setPointerCapture(e.pointerId);
    });

    root.addEventListener('pointermove', (e) => {
      if (!petUi.dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 6) moved = true;
      if (!moved) return;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const nx = Math.max(12, Math.min(vw - 88, baseX + dx));
      const ny = Math.max(70, Math.min(vh - 200, baseY + dy));
      root.style.transform = `translate3d(${Math.round(nx)}px, ${Math.round(ny)}px, 0)`;
    });

    root.addEventListener('pointerup', (e) => {
      if (!petUi.dragging) return;
      petUi.dragging = false;
      root.classList.remove('dragging');
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;

      if (!moved) {
        // 轻戳摸头！
        state.pet = state.pet || { xRatio: 0.92, yRatio: 0.76, hidden: false, energy: 82, intimacy: 15 };
        state.pet.intimacy = (state.pet.intimacy || 0) + 1;
        D.saveState(state);
        fxApi.burst(e.clientX, e.clientY, ['#f472b6', '#c084fc', '#38bdf8']);
        playTone('pet');
        petUi.mood = 'happy';
        petSay(D.pickPetThought(state), 4500, { force: true });
        if (petUi.moodTimer) clearTimeout(petUi.moodTimer);
        petUi.moodTimer = setTimeout(() => { petUi.moodTimer = null; petUi.mood = 'idle'; renderPet(); }, 750);
        return;
      }

      // 拖拽结束：磁吸贴边并记住比例
      const nx = Math.max(12, Math.min(vw - 88, baseX + (e.clientX - startX)));
      const ny = Math.max(70, Math.min(vh - 200, baseY + (e.clientY - startY)));
      const snapX = nx + 37 > vw / 2 ? vw - 90 : 16;
      state.pet = state.pet || {};
      state.pet.xRatio = snapX / vw;
      state.pet.yRatio = ny / vh;
      D.saveState(state);
      playTone('pop');
      renderPet();
    });

    root.addEventListener('click', (e) => {
      if (e.target.closest('#pet-restore-btn')) {
        state.pet.hidden = false;
        D.saveState(state);
        playTone('pet');
        petNotifyState();
        petUi.mood = 'happy';
        petSay('我回来啦！随时呼唤我 ~', 2200, { force: true });
        if (petUi.moodTimer) clearTimeout(petUi.moodTimer);
        petUi.moodTimer = setTimeout(() => { petUi.moodTimer = null; petUi.mood = 'idle'; renderPet(); }, 900);
        return;
      }
      if (e.target.closest('#pet-menu-btn')) {
        e.stopPropagation();
        petUi.menuOpen = !petUi.menuOpen;
        if (petUi.menuOpen) petUi.bubble = '';
        playTone('pop');
        renderPet();
        return;
      }
      const appearanceBtn = e.target.closest('[data-pet-appearance]');
      if (appearanceBtn) {
        state.pet = state.pet || {};
        state.pet.appearance = appearanceBtn.dataset.petAppearance;
        D.saveState(state);
        petUi.menuOpen = false;
        const a = PET_APPEARANCES.find(x => x.key === state.pet.appearance);
        playTone('pop');
        petSay(`我变成${a ? a.label : '新形象'}啦，还认得我吗？${a ? a.emoji : ''}`, 3500, { force: true });
        renderPet();
        return;
      }

      const actBtn = e.target.closest('[data-pet-act]');
      if (actBtn) {
        const act = actBtn.dataset.petAct;
        petUi.menuOpen = false;
        if (act === 'feed') {
          state.pet.energy = Math.min(100, (state.pet.energy || 80) + 5);
          state.pet.intimacy = (state.pet.intimacy || 15) + 2;
          D.saveState(state);
          petUi.mood = 'eating';
          const r = root.getBoundingClientRect ? root.getBoundingClientRect() : { left: 400, top: 400 };
          fxApi.burst(r.left + 36, r.top + 36, ['#fbbf24', '#f472b6', '#34d399']);
          playTone('celebrate');
          petSay('啊呜！超甜的能量糖果，活力 +5% 🍬✨', 3800, { force: true });
          setTimeout(() => { petUi.mood = 'happy'; renderPet(); }, 350);
          setTimeout(() => { petUi.mood = 'idle'; renderPet(); }, 1050);
        } else if (act === 'pomo') {
          togglePomodoro();
        } else if (act === 'zen') {
          openZenFocus();
        } else if (act === 'breath') {
          openBreathingOrb();
        } else if (act === 'chat') {
          switchTab('ai');
        } else if (act === 'cmd') {
          openCmd();
        } else if (act === 'quiet') {
          const nextOff = !petQuietOff();
          try { if (nextOff) localStorage.setItem('wisdom_xh_quiet_v1', '0'); else localStorage.removeItem('wisdom_xh_quiet_v1'); } catch (_) {}
          try { if (window.__wrPetPlusBridge && window.__wrPetPlusBridge.setSettings) window.__wrPetPlusBridge.setSettings({ mode: nextOff ? 'quiet' : 'normal' }); } catch (_) {}
          try { const cb = document.getElementById('wr-xh-quiet'); if (cb) cb.checked = !nextOff; } catch (_) {}
          petClearBubble();
          petUi.menuOpen = false;
          renderPet();
          toast(nextOff ? '已关闭安静陪伴：小黑保持安静，不主动反馈' : '已开启安静陪伴：小黑只用简短表情与动作陪伴');
        } else if (act === 'hide') {
          state.pet.hidden = true;
          petClearBubble();
          petUi.menuOpen = false;
          D.saveState(state);
          renderPet();
          petNotifyState();
          toast('小智已收起到角落光球，随时点击唤回');
        }
      }
    });

    // 支持直接把待办或任意文字拖进小智肚子里
    document.addEventListener('dragstart', (e) => {
      const row = e.target.closest && e.target.closest('[data-drag-text]');
      if (row && e.dataTransfer) {
        e.dataTransfer.setData('text/plain', row.dataset.dragText || '');
      }
    });
    root.addEventListener('dragover', (e) => {
      e.preventDefault();
      root.classList.add('drop-ready');
      if (petUi.mood !== 'eating') { petUi.mood = 'eating'; renderPet(); }
    });
    root.addEventListener('dragleave', () => {
      root.classList.remove('drop-ready');
      if (petUi.mood === 'eating') { petUi.mood = 'idle'; renderPet(); }
    });
    root.addEventListener('drop', (e) => {
      e.preventDefault();
      root.classList.remove('drop-ready');
      const dropped = (e.dataTransfer && e.dataTransfer.getData('text/plain') || '').trim();
      petUi.mood = 'idle';
      if (!dropped) { renderPet(); return; }
      const det = D.detectMemoTime(dropped);
      const droppedTaskId = 't_' + Date.now();
      state.tasks.unshift({
        id: droppedTaskId,
        title: dropped.slice(0, 32),
        category: 'life',
        priority: 1,
        done: false,
        dueAt: det ? det.iso : null,
      });
      markRecentTask(droppedTaskId);
      commit();
      playTone('celebrate');
      const r = root.getBoundingClientRect ? root.getBoundingClientRect() : { left: 400, top: 400 };
      fxApi.burst(r.left + 36, r.top + 36);
      petCelebrate(det ? `我吃下啦！识别到「${det.label}」，已排进时间轴 ✨` : `收到「${dropped.slice(0, 14)}」，已帮你标为高优待办！`);
    });

    window.addEventListener('resize', () => { renderPet(); petCheckTypingOverlap(); });
  }

  // 供小黑情境层（cloud-ext.js）只调用现有控制器：不创建第二个小黑实例
  window.__wrPetCtl = {
    refresh: function () {
      if (petQuietOff() || petConciseOn() || petFocusRunning() || petHasQuietSession() || petIsSleeping()) petClearBubble();
      renderPet();
    },
    restore: function () {
      state.pet = state.pet || { xRatio: 0.92, yRatio: 0.76, hidden: false, energy: 82, intimacy: 15 };
      state.pet.hidden = false;
      D.saveState(state);
      renderPet();
      petNotifyState();
    },
    isHidden: function () { return petIsSleeping(); },
  };

  function renderAll() {
    if (activeTab === 'today') renderToday();
    if (activeTab === 'ai') renderAiPage();
    if (activeTab === 'modules') renderModulesPage();
    if (activeTab === 'review') renderReviewPage();
    if (activeTab === 'settings') renderSettingsPage();
  }

  /* ---------- 屏幕亮灭 → 睡眠监测（内置常开，页面可见性 API 推断手机屏幕亮/灭） ---------- */
  function ensureScreenSleep() {
    state.sleep = state.sleep || {};
    if (!state.sleep.screen) state.sleep.screen = { events: [], sessions: [], lastAnalyzedAt: null };
    if (!Array.isArray(state.sleep.screen.events)) state.sleep.screen.events = [];
    if (!Array.isArray(state.sleep.screen.sessions)) state.sleep.screen.sessions = [];
    return state.sleep.screen;
  }

  function recordScreenEvent(st, silent) {
    const ss = ensureScreenSleep();
    const now = Date.now();
    const last = ss.events[ss.events.length - 1];
    if (last && last.state === st && now - last.ts < 5000) return;
    ss.events.push({ state: st, ts: now });
    const cutoff = now - 8 * 24 * 3600 * 1000; // 只保留近 8 天事件
    ss.events = ss.events.filter(ev => ev.ts >= cutoff);
    if (!silent) D.saveState(state);
  }

  function analyzeScreenSleepNow(silent) {
    const ss = ensureScreenSleep();
    const now = Date.now();
    const sessions = D.analyzeScreenSleep(ss.events, now);
    ss.sessions = sessions;
    ss.lastAnalyzedAt = now;
    D.syncScreenSleep(state, sessions);
    D.saveState(state);
    if (!silent) {
      if (activeModal === 'sleep') renderModalContent();
      renderAll();
    }
  }

  function initScreenSleepTracker() {
    // 打开页面时视为屏幕亮
    recordScreenEvent(document.hidden ? 'off' : 'on', true);
    // 熄屏 / 切后台 = hidden；亮屏回到页面 = visible
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        recordScreenEvent('off');
      } else {
        recordScreenEvent('on');
        analyzeScreenSleepNow(false);
      }
    });
    // 启动时先分析一遍已有记录
    analyzeScreenSleepNow(true);
  }

  /* ---------- 启动 ---------- */
  // task-010：把职业选择延后到当前弹层关闭（登录 / 新手引导 / 其他弹层优先）
  function openOccupationOnboardingWhenFree() {
    if (state.occupationChosen) return;
    var tryCount = 0;
    var wait = function () {
      tryCount++;
      if (state.occupationChosen) return;
      if (document.querySelector('.wr-auth-mask') || document.querySelector('#wr-guide-mask')) {
        if (tryCount < 240) setTimeout(wait, 250);
        return;
      }
      if (activeModal) {
        if (tryCount < 240) setTimeout(wait, 250);
        return;
      }
      openModal('occupation-onboarding');
    };
    wait();
  }
  window.__wrOpenOccupationOnboarding = openOccupationOnboardingWhenFree;
  applyTheme();
  initAuroraCanvas();
  initFxCanvas();
  bindEvents();
  renderAll();
  initCompanionPet();
  initScreenSleepTracker();
  // 空闲时预载本地 SheetJS，保证之后离线也能导出 XLSX（不阻塞首屏）
  try {
    var warmXlsx = function () { try { if (!window.XLSX) loadXlsx().catch(function () {}); } catch (_) {} };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(warmXlsx, { timeout: 2500 });
    else setTimeout(warmXlsx, 1500);
  } catch (_) {}
  // 首次进入：轻量职业选择（可跳过，默认上班族）；新手引导自动展示期间由其接管延后
  if (!state.occupationChosen) {
    setTimeout(() => {
      var held = false;
      try { held = typeof window.__wrGuideHoldsOnboarding === 'function' && window.__wrGuideHoldsOnboarding(); } catch (_) {}
      if (held) return;
      if (document.querySelector('.wr-auth-mask')) { openOccupationOnboardingWhenFree(); return; }
      if (!state.occupationChosen && !activeModal) openModal('occupation-onboarding');
    }, 420);
  }
})();
