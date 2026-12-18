/* ==========================================================================
   小智设置助手：受限自然语言设置解析 + 白名单桥接 + 确认后应用 + 撤销
   - 不调用模型生成设置指令，不任意写存储
   - 只调用既有公开桥接（appearance / personalize / theme / home / modules / reminders / pet）
   - 密码、API Key、账号凭证、备份口令等敏感内容不进入模型，也不写入普通聊天记录
   ========================================================================== */
(function () {
  'use strict';
  var SENSITIVE_RE = /密码|passcode|password|api[\s_-]*key|apikey|secret|密钥|私钥|令牌|token|凭证|凭据|备份口令|口令|账号|帐户|账户|sk-[A-Za-z0-9_-]{6,}/i;
  var SETTING_KW_RE = /(设置|字体|字号|背景|壁纸|布局|排版|主题|强调色|主题色|颜色|密度|首页|今天页|入口|回顾|续接|问候|模块|提醒|通知|免打扰|勿扰|小黑|陪伴|常用|固定|清透|纯白|简洁|紧凑|宽松|模式|夜间|深色|浅色|白天)/;
  var SETTING_VERB_RE = /(调大|调小|调成|调为|调到|调得|设成|设置成|设置得|设为|设置为|改|切换|切成|切到|换成|换到|放大|缩小|更大|更小|大一点|小一点|大一些|小一些|调整|关闭|关掉|开启|打开|隐藏|显示|不要|减少|精简|取消|恢复|改到|重置|放到|放在|移到|移至|安静|活跃|正常|少提醒|少打扰|减少提醒|别提醒|不要提醒|用|保留)/;
  var DIRECT_CMD_RE = /(简洁布局|清透布局|简洁排版|清透排版|纯白背景|清透亮色背景|动态壁纸|背景.{0,4}(清透|纯白|动态)|字体.{0,4}(大|小|标准|大字|跟随系统)|字号.{0,4}(大|小)|(信息)?密度.{0,4}(紧凑|宽松|标准)|(强调色|主题色|颜色).{0,6}(海盐|紫|绿|橙|粉|蓝|默认)|(主题|模式).{0,4}(深色|夜间|浅色|白天|暖阳|森野|海盐|樱花|极地|黄昏|植物园|星夜)|小黑.{0,4}(隐藏|显示|安静|活跃|放大|缩小|右下|左下)|减少首页模块|精简首页模块)/;
  var LAYOUT_FMT = { clear: '清透', simple: '简洁' };
  var BG_FMT = { clear: '清透亮色', white: '纯白素色', wallpaper: '动态壁纸' };
  var FONT_FMT = { standard: '标准', large: '较大', xlarge: '大字', system: '跟随系统' };
  var DENSITY_FMT = { compact: '紧凑', standard: '标准', cozy: '宽松' };
  var ACCENT_FMT = { 'default': '主题默认', ocean: '海盐青', violet: '靛紫', green: '青翠', amber: '暖阳', rose: '莓果', blue: '晴空' };
  var MOTION_FMT = { standard: '标准', reduce: '减弱', off: '关闭' };
  var PET_MODE_FMT = { quiet: '安静陪伴', normal: '正常陪伴', active: '活跃陪伴', hidden: '完全隐藏' };
  var PET_SIZE_FMT = { sm: '小号', md: '标准', lg: '大号' };
  var PET_POS_FMT = { br: '右下', bl: '左下', tr: '右上', tl: '左上' };
  var PET_ANIM_FMT = { off: '关闭', low: '低', normal: '标准', high: '活跃' };
  var PET_POS_XY = { br: [0.92, 0.76], bl: [0.06, 0.76], tr: [0.92, 0.22], tl: [0.06, 0.22] };
  var REMINDER_META = { morning: '每日开始', task: '任务', study: '学习', evening: '晚间回顾' };
  var BUILTIN_ALIASES = {
    weather: ['天气', '气温'], meals: ['吃饭', '饮食', '三餐', '菜谱', '食谱'], fitness: ['健身', '锻炼', '训练'],
    sports: ['运动', '跑步'], sleep: ['睡眠', '睡觉', '作息'], period: ['生理期', '经期', '月经'],
    medicine: ['吃药', '服药', '用药', '药品'], tasks: ['待办', '任务', '事项'], memo: ['备忘录', '便签', '笔记'],
    work: ['课表', '课程表', '课程', '上课'], wardrobe: ['衣橱', '穿搭', '衣品', '衣柜', '衣服'],
    entertainment: ['娱乐', '游戏', '放松']
  };
  var CORE_MODULE_IDS = ['tasks', 'memo', 'work', 'sleep', 'weather', 'meals', 'fitness'];
  var agentProposals = {};

  function $(sel, root) { return (root || document).querySelector(sel); }
  function D() { return window.WisdomData || {}; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function appB() { return window.__wrAiChatBridge || {}; }
  function appearanceB() { return {
    get: function () { try { return window.__wrAppearanceGet ? window.__wrAppearanceGet() : ((window.__wrAppearanceState && window.__wrAppearanceState()) || {}); } catch (_) { return {}; } },
    setLayout: function (v) { if (typeof window.__wrAppearanceSetLayout !== 'function') throw new Error('外观设置接口不可用'); return window.__wrAppearanceSetLayout(v) === true; },
    setBg: function (v) { if (typeof window.__wrAppearanceSetBackground !== 'function') throw new Error('外观设置接口不可用'); return window.__wrAppearanceSetBackground(v) === true; }
  }; }
  function pzB() { return window.__wrPersonalizeBridge || {}; }
  function themeB() { return window.__wrThemeBridge || {}; }
  function homeB() { return window.__wrHomeEntryBridge || {}; }
  function moduleB() { return window.__wrModuleSettingsBridge || {}; }
  function wbB() { return window.__wrWorkbench || {}; }
  function remB() { return window.__wrReminderBridge || {}; }
  function petB() { return window.__wrPetPlusBridge || {}; }
  function petSwitchB() { return window.__wrPetSwitch || window.__wrPetPlusBridge || {}; }

  function pushMain(msg) { try { return appB().appendMessage ? appB().appendMessage(msg) : false; } catch (_) { return false; } }
  function nowIso() { return new Date().toISOString(); }
  function localModeHint() {
    var offline = false;
    try { offline = (typeof navigator !== 'undefined' && navigator.onLine === false); } catch (_) {}
    if (offline) return '当前处于离线状态：云端能力不可用，但以下设置全部在本机生效，可正常确认和撤销。';
    var guest = true, localMode = true;
    try { guest = !localStorage.getItem('wisdom_auth_token_v1'); } catch (_) {}
    try {
      var st = JSON.parse(localStorage.getItem('wisdom_platform_web_v1') || '{}') || {};
      var cfg = st.aiConfig || {};
      localMode = cfg.mode !== 'cloud' || !String(cfg.apiKey || '').trim();
    } catch (_) {}
    if (guest || localMode) return '当前为本地/访客模式：云端能力不可用或不参与，以下设置只保存在本机并立即生效，可正常确认和撤销。';
    return '';
  }
  function uid(prefix) { return (prefix || 'ai_set_') + Date.now() + '_' + Math.random().toString(36).slice(2, 6); }

  /* ---------------- 白名单操作注册表 ---------------- */
  var OPS = {
    layout: {
      cat: 'appearance', label: function () { return '布局'; },
      get: function () { return appearanceB().get().layout || 'clear'; },
      set: function (v) { return appearanceB().setLayout(v); },
      format: function (v) { return LAYOUT_FMT[v] || String(v); }
    },
    background: {
      cat: 'appearance', label: function () { return '背景'; },
      get: function () { return appearanceB().get().bg || 'clear'; },
      set: function (v) { return appearanceB().setBg(v); },
      format: function (v) { return BG_FMT[v] || String(v); }
    },
    font: {
      cat: 'appearance', label: function () { return '字体大小'; },
      get: function () { var s = pzB().state ? pzB().state() : {}; return s.font || 'standard'; },
      set: function (v) { if (!pzB().set) throw new Error('个性化设置接口不可用'); pzB().set('font', v); return true; },
      format: function (v) { return FONT_FMT[v] || String(v); }
    },
    density: {
      cat: 'appearance', label: function () { return '信息密度'; },
      get: function () { var s = pzB().state ? pzB().state() : {}; return s.density || 'standard'; },
      set: function (v) { if (!pzB().set) throw new Error('个性化设置接口不可用'); pzB().set('density', v); return true; },
      format: function (v) { return DENSITY_FMT[v] || String(v); }
    },
    accent: {
      cat: 'appearance', label: function () { return '强调色'; },
      get: function () { var s = pzB().state ? pzB().state() : {}; return s.accent || 'default'; },
      set: function (v) { if (!pzB().set) throw new Error('个性化设置接口不可用'); pzB().set('accent', v); return true; },
      format: function (v) { return ACCENT_FMT[v] || String(v); }
    },
    motion: {
      cat: 'appearance', label: function () { return '动效等级'; },
      get: function () { var s = pzB().state ? pzB().state() : {}; return s.motion || 'standard'; },
      set: function (v) { if (!pzB().set) throw new Error('个性化设置接口不可用'); pzB().set('motion', v); return true; },
      format: function (v) { return MOTION_FMT[v] || String(v); }
    },
    theme: {
      cat: 'appearance', label: function () { return '主题'; },
      get: function () { return themeB().get ? themeB().get() : 'light'; },
      set: function (v) { if (!themeB().set) throw new Error('主题设置接口不可用'); return themeB().set(v) === true; },
      format: function (v) {
        try {
          var opts = themeB().options ? themeB().options() : [];
          var hit = opts.find(function (o) { return o.key === v; });
          if (hit) return hit.label;
        } catch (_) {}
        return v;
      }
    },
    homeReview: {
      cat: 'home', label: function () { return '首页回顾入口'; },
      get: function () { var h = homeB().get ? homeB().get() : {}; return h.review !== false; },
      set: function (v) { if (!homeB().setReview) throw new Error('首页设置接口不可用'); return homeB().setReview(!!v) === true; },
      format: function (v) { return v ? '开启' : '关闭'; }
    },
    homeContinue: {
      cat: 'home', label: function () { return '首页续接入口'; },
      get: function () { var s = pzB().state ? pzB().state() : {}; return s.continueEnabled !== false; },
      set: function (v) { if (!pzB().set) throw new Error('首页设置接口不可用'); pzB().set('continue', !!v); return true; },
      format: function (v) { return v ? '开启' : '关闭'; }
    },
    homeGreeting: {
      cat: 'home', label: function () { return '首页问候显示'; },
      get: function () { var s = pzB().state ? pzB().state() : {}; return !s.greetingHidden; },
      set: function (v) { if (!pzB().set) throw new Error('首页设置接口不可用'); pzB().set('greeting', !!v); return true; },
      format: function (v) { return v ? '开启' : '关闭'; }
    },
    builtin: {
      cat: 'home', label: function (ex) { return '模块「' + (ex.name || ex.id) + '」'; },
      get: function (ex) { var s = moduleB().get ? moduleB().get() : {}; return !!(s.enabled && s.enabled[ex.id]); },
      set: function (v, ex) { if (!moduleB().setEnabled) throw new Error('模块设置接口不可用'); return moduleB().setEnabled(ex.id, !!v) === true; },
      format: function (v) { return v ? '已启用' : '已隐藏'; }
    },
    pin: {
      cat: 'home', label: function (ex) { return '常用模块「' + (ex.name || ex.entryId) + '」'; },
      get: function (ex) { try { return (wbB().listPinned ? wbB().listPinned() : []).indexOf(ex.entryId) >= 0; } catch (_) { return false; } },
      set: function (v, ex) {
        if (!wbB().pinById || !wbB().unpinById) throw new Error('工作台接口不可用');
        if (v) {
          if ((wbB().listPinned ? wbB().listPinned() : []).indexOf(ex.entryId) >= 0) return true;
          return wbB().pinById(ex.entryId) === true;
        }
        if ((wbB().listPinned ? wbB().listPinned() : []).indexOf(ex.entryId) < 0) return true;
        wbB().unpinById(ex.entryId);
        return true;
      },
      format: function (v) { return v ? '已加入常用' : '未加入常用'; }
    },
    reminderType: {
      cat: 'reminder', label: function (ex) { return '「' + ex.label + '」提醒'; },
      get: function (ex) { var c = remB().config ? remB().config() : {}; return !!(c.types && c.types[ex.type] && c.types[ex.type].enabled); },
      set: function (v, ex) {
        if (!remB().setConfig) throw new Error('提醒设置接口不可用');
        var patch = { types: {} }; patch.types[ex.type] = { enabled: !!v };
        remB().setConfig(patch); return true;
      },
      format: function (v) { return v ? '开启' : '关闭'; }
    },
    reminderTime: {
      cat: 'reminder', label: function (ex) { return '「' + ex.label + '」提醒时间'; },
      get: function (ex) { var c = remB().config ? remB().config() : {}; return (c.types && c.types[ex.type] && c.types[ex.type].time) || ''; },
      set: function (v, ex) {
        if (!remB().setConfig) throw new Error('提醒设置接口不可用');
        var patch = { types: {} }; patch.types[ex.type] = { time: v };
        remB().setConfig(patch); return true;
      },
      format: function (v) { return String(v || ''); }
    },
    quietEnabled: {
      cat: 'reminder', label: function () { return '免打扰'; },
      get: function () { var q = remB().quiet ? remB().quiet() : {}; return !!q.enabled; },
      set: function (v) { if (!remB().setQuiet) throw new Error('免打扰设置接口不可用'); remB().setQuiet({ enabled: !!v }); return true; },
      format: function (v) { return v ? '开启' : '关闭'; }
    },
    quietStart: {
      cat: 'reminder', label: function () { return '免打扰开始时间'; },
      get: function () { var q = remB().quiet ? remB().quiet() : {}; return q.start || '22:00'; },
      set: function (v) { if (!remB().setQuiet) throw new Error('免打扰设置接口不可用'); remB().setQuiet({ start: v }); return true; },
      format: function (v) { return String(v || ''); }
    },
    quietEnd: {
      cat: 'reminder', label: function () { return '免打扰结束时间'; },
      get: function () { var q = remB().quiet ? remB().quiet() : {}; return q.end || '07:30'; },
      set: function (v) { if (!remB().setQuiet) throw new Error('免打扰设置接口不可用'); remB().setQuiet({ end: v }); return true; },
      format: function (v) { return String(v || ''); }
    },
    petVisible: {
      cat: 'reminder', label: function () { return '小黑显示'; },
      get: function () { try { return !!(petSwitchB().isVisible ? petSwitchB().isVisible() : true); } catch (_) { return true; } },
      set: function (v) {
        if (!petSwitchB().setVisible) throw new Error('小黑设置接口不可用');
        petSwitchB().setVisible(!!v); return true;
      },
      format: function (v) { return v ? '显示' : '隐藏'; }
    },
    petMode: {
      cat: 'reminder', label: function () { return '小黑陪伴模式'; },
      get: function () { try { return (petB().settings ? petB().settings() : {}).mode || 'normal'; } catch (_) { return 'normal'; } },
      set: function (v) { if (!petB().setSettings) throw new Error('小黑设置接口不可用'); petB().setSettings({ mode: v }); return true; },
      format: function (v) { return PET_MODE_FMT[v] || String(v); }
    },
    petSize: {
      cat: 'reminder', label: function () { return '小黑大小'; },
      get: function () { try { return (petB().settings ? petB().settings() : {}).size || 'md'; } catch (_) { return 'md'; } },
      set: function (v) { if (!petB().setSettings) throw new Error('小黑设置接口不可用'); petB().setSettings({ size: v }); return true; },
      format: function (v) { return PET_SIZE_FMT[v] || String(v); }
    },
    petPosition: {
      cat: 'reminder', label: function () { return '小黑位置'; },
      get: function () { try { return (petB().settings ? petB().settings() : {}).position || 'br'; } catch (_) { return 'br'; } },
      set: function (v) {
        if (!petB().setSettings) throw new Error('小黑设置接口不可用');
        petB().setSettings({ position: v });
        var xy = PET_POS_XY[v];
        if (xy && typeof window.__wrPetSetPosition === 'function') window.__wrPetSetPosition(xy[0], xy[1]);
        return true;
      },
      format: function (v) { return PET_POS_FMT[v] || String(v); }
    },
    petAnimation: {
      cat: 'reminder', label: function () { return '小黑动画'; },
      get: function () { try { return (petB().settings ? petB().settings() : {}).animation || 'normal'; } catch (_) { return 'normal'; } },
      set: function (v) { if (!petB().setSettings) throw new Error('小黑设置接口不可用'); petB().setSettings({ animation: v }); return true; },
      format: function (v) { return PET_ANIM_FMT[v] || String(v); }
    }
  };

  /* ---------------- 解析辅助 ---------------- */
  function ok(kind, value, extra) { return { intent: { kind: kind, value: value, extra: extra || {} } }; }
  function many(intents) { return { intents: intents }; }
  function err(type, text, cat) { return { error: { type: type, text: text, cat: cat || '' } }; }
  function looksSettingLike(text) {
    return SETTING_KW_RE.test(text) && (SETTING_VERB_RE.test(text) || DIRECT_CMD_RE.test(text));
  }
  function looksSettingClause(text) {
    return SETTING_KW_RE.test(text) && SETTING_VERB_RE.test(text);
  }
  function guessCat(text) {
    if (/字体|背景|壁纸|布局|排版|主题|强调色|颜色|密度|动效|外观/.test(text)) return 'appearance';
    if (/提醒|通知|免打扰|勿扰|小黑|陪伴/.test(text)) return 'reminder';
    if (/模块|首页|常用|固定/.test(text)) return 'home';
    if (/记忆|隐私|小智|AI|风格/.test(text)) return 'ai';
    if (/备份|账号|数据/.test(text)) return 'data';
    return '';
  }
  function splitClauses(text) {
    return String(text || '')
      .replace(/[。；;！!]+/g, '，')
      .split(/[，,、]+|(?:并且|同时|然后|另外|并|再|和)(?=(?:把|将|切|改|调|关闭|关掉|开启|打开|显示|隐藏|减少|精简|取消|固定|设|换|恢复|把|将))/)
      .map(function (x) { return String(x || '').trim(); })
      .filter(Boolean);
  }
  function parseTimeToken(h, m) {
    var hh = Number(h);
    var mm = (m === undefined || m === null || m === '') ? 0 : Number(String(m).replace(/[^\d]/g, '') || 0);
    if (!isFinite(hh) || !isFinite(mm)) return null;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }
  function reminderTypeInText(text) {
    if (/每日开始|每天开始|晨间|早晨开始|早晨提醒|早起提醒|每天早上的提醒/.test(text)) return 'morning';
    if (/晚间回顾|晚间提醒|晚上回顾|睡前回顾|复盘提醒|晚间复盘/.test(text)) return 'evening';
    if (/任务提醒|待办提醒|任务通知|待办通知/.test(text)) return 'task';
    if (/学习提醒|学习通知/.test(text)) return 'study';
    return '';
  }
  function findBuiltinByName(text) {
    var reg = (D().MODULE_REGISTRY || []);
    var best = null;
    reg.forEach(function (m) {
      var names = [m.name].concat(BUILTIN_ALIASES[m.id] || []).filter(Boolean);
      names.forEach(function (n) {
        if (String(n).length >= 1 && text.indexOf(n) >= 0) {
          if (!best || String(n).length > best.match.length) best = { id: m.id, name: m.name, match: String(n) };
        }
      });
    });
    return best;
  }
  function findCustomByName(text) {
    try {
      var st = moduleB().get ? moduleB().get() : {};
      var list = st.customModules || [];
      var best = null;
      list.forEach(function (cm) {
        if (cm && cm.name && text.indexOf(cm.name) >= 0 && (!best || cm.name.length > best.name.length)) best = { id: cm.id, name: cm.name };
      });
      return best;
    } catch (_) { return null; }
  }
  function catalogEntries() {
    try { return (wbB().catalog ? wbB().catalog() : { entries: [] }).entries || []; } catch (_) { return []; }
  }
  function findCatalogEntryInText(text) {
    var entries = catalogEntries();
    var best = null;
    entries.forEach(function (e) {
      var names = [e.name].concat(Array.isArray(e.aliases) ? e.aliases : []).filter(Boolean);
      names.forEach(function (n) {
        var s = String(n);
        if (s.length >= 2 && text.indexOf(s) >= 0 && (!best || s.length > best.match.length)) best = { id: e.id, name: e.name, match: s };
      });
    });
    return best;
  }
  function findCatalogEntryByName(q) {
    var text = String(q || '').trim().replace(/模块$/, '');
    if (!text) return null;
    if (wbB().findEntryByName) {
      try { var e = wbB().findEntryByName(text); if (e) return { id: e.id, name: e.name }; } catch (_) {}
    }
    var entries = catalogEntries();
    for (var i = 0; i < entries.length; i++) if (entries[i].name === text) return { id: entries[i].id, name: entries[i].name };
    return null;
  }

  function parseClause(raw) {
    var text = String(raw || '').trim();
    if (!text) return null;
    // 清透单用有歧义：可能是排版也可能是背景
    if (/清透/.test(text) && !/(排版|布局|背景|亮色|主题|壁纸)/.test(text)) {
      return err('ambiguous', '「清透」可以指清透排版或清透亮色背景，你想调整哪一个？可以说「改成清透排版」或「背景设为清透亮色」。', 'appearance');
    }
    // 1) 布局 / 排版
    if (/(布局|排版)/.test(text) || (/(改成|改为|切成|切到|换成|换到|设为|设置为)\s*简洁/.test(text) && !/(背景|壁纸|小黑|字体|主题)/.test(text))) {
      if (/简洁/.test(text)) return ok('layout', 'simple');
      if (/清透/.test(text)) return ok('layout', 'clear');
      return err('ambiguous', '想要清透排版还是简洁排版？', 'appearance');
    }
    // 2) 背景 / 壁纸
    if (/(背景|壁纸)/.test(text) || /纯白/.test(text)) {
      if (/动态壁纸/.test(text)) return ok('background', 'wallpaper');
      if (/纯白|素色|白底|白色背景/.test(text)) return ok('background', 'white');
      if (/清透亮色|清透背景|亮色背景|明亮背景/.test(text)) return ok('background', 'clear');
      if (/清透/.test(text)) return err('ambiguous', '背景想设为清透亮色还是纯白素色？', 'appearance');
      if (/(切|改|换|设|调|用|关|关闭)/.test(text)) return err('unsupported', '背景可以设为「清透亮色」「纯白素色」或「动态壁纸」，请告诉我你想换成哪一种。', 'appearance');
    }
    // 3) 字体大小
    if (/(字体|字号|文字大小)/.test(text)) {
      if (/跟随系统|系统字号/.test(text)) return ok('font', 'system');
      if (/最大|特大|超大|再大|更大|很大/.test(text)) return ok('font', 'xlarge');
      if (/调大|大一点|大一些|大点|大些|放大|较大|大字|变大/.test(text)) return ok('font', 'large');
      if (/调小|小一点|小一些|小点|小些|缩小|变小|标准|正常|默认/.test(text)) return ok('font', 'standard');
      return err('ambiguous', '想把字体调大、调小，还是恢复标准 / 跟随系统？', 'appearance');
    }
    // 4) 信息密度
    if (/(信息密度|密度|间距)/.test(text)) {
      if (/紧凑|紧一点|更紧|紧密/.test(text)) return ok('density', 'compact');
      if (/宽松|松一点|宽一点|更宽/.test(text)) return ok('density', 'cozy');
      if (/标准|正常|默认/.test(text)) return ok('density', 'standard');
      return err('ambiguous', '信息密度想设为紧凑、标准还是宽松？', 'appearance');
    }
    // 5) 动效
    if (/(动效|动画|过渡|低功耗)/.test(text) && !/(小黑|宠物)/.test(text)) {
      if (/关闭|关掉|不要|停止|关/.test(text)) return ok('motion', 'off');
      if (/减弱|减少|降低|少一点/.test(text)) return ok('motion', 'reduce');
      if (/标准|正常|恢复|开启|打开/.test(text)) return ok('motion', 'standard');
      return err('ambiguous', '动效想设为标准、减弱还是关闭？', 'appearance');
    }
    // 6) 强调色
    if (/(强调色|主题色|点缀色|高亮色|颜色)/.test(text)) {
      if (/默认|重置|恢复/.test(text)) return ok('accent', 'default');
      if (/海盐|深青|青蓝|蓝绿/.test(text)) return ok('accent', 'ocean');
      if (/靛紫|紫色|紫/.test(text)) return ok('accent', 'violet');
      if (/青翠|绿色|森绿|翠绿|绿/.test(text)) return ok('accent', 'green');
      if (/暖阳|橙色|橘色|黄色|橙|黄/.test(text)) return ok('accent', 'amber');
      if (/莓果|玫红|粉色|粉红|粉|玫/.test(text)) return ok('accent', 'rose');
      if (/晴空|蓝色|天蓝|蓝/.test(text)) return ok('accent', 'blue');
      return err('ambiguous', '强调色想换成哪一种？例如海盐青、靛紫、青翠、暖阳、莓果或晴空。', 'appearance');
    }
    // 7) 主题
    if (/(主题|模式)/.test(text)) {
      var tv = '';
      if (/深色|暗色|夜间|黑色|黑夜/.test(text)) tv = 'dark';
      else if (/浅色|白天|亮色|日间/.test(text)) tv = 'light';
      else if (/暖阳/.test(text)) tv = 'warm';
      else if (/森野|森林/.test(text)) tv = 'forest';
      else if (/海盐/.test(text)) tv = 'ocean';
      else if (/樱花/.test(text)) tv = 'rose';
      else if (/极地/.test(text)) tv = 'arctic';
      else if (/黄昏/.test(text)) tv = 'golden';
      else if (/植物园/.test(text)) tv = 'botanical';
      else if (/星夜|星空/.test(text)) tv = 'galaxy';
      if (tv) return ok('theme', tv);
      if (/(改|换|切|设|调|用|恢复|开启|关闭|打开)/.test(text)) {
        return err('unsupported', '主题可以切换为白天 / 夜间 / 暖阳 / 森野 / 海盐 / 樱花 / 极地 / 黄昏 / 植物园 / 星夜，请告诉我具体名称。', 'appearance');
      }
    }
    // 8) 首页入口
    if (/首页/.test(text) || /(问候显示|续接显示|续接入口|续接建议|回顾入口|复盘入口)/.test(text)) {
      var offH = /(关闭|关掉|不要|隐藏|去掉|取消|停用|别显示)/.test(text);
      var onH = /(开启|打开|显示|恢复|保留|要)/.test(text) && !offH;
      var hv = offH ? false : (onH ? true : null);
      if (/(问候)/.test(text) && hv !== null) return ok('homeGreeting', hv);
      if (/(续接|继续)/.test(text) && hv !== null) return ok('homeContinue', hv);
      if (/(回顾|复盘)/.test(text) && hv !== null) return ok('homeReview', hv);
      if (/(问候|续接|回顾|复盘)/.test(text) && hv === null) return err('ambiguous', '是想开启还是关闭首页的问候 / 续接 / 回顾入口？', 'home');
    }
    // 9) 提醒与免打扰
    if (/(提醒|通知|免打扰|勿扰)/.test(text)) {
      if (/(晚上|夜间|睡前|晚间)/.test(text) && /(少提醒|少打扰|别提醒|不要提醒|减少提醒|少一点提醒|少点提醒)/.test(text)) {
        return { intent: { kind: 'eveningCalm', value: true, extra: {} } };
      }
      if (/(少提醒|少打扰)/.test(text)) {
        return { intent: { kind: 'eveningCalm', value: true, extra: {} } };
      }
      if (/(免打扰|勿扰)/.test(text)) {
        var qv = /(关闭|关掉|不要|取消|停用)/.test(text) ? false : (/(开启|打开|启用|恢复)/.test(text) ? true : null);
        var tr = text.match(/(\d{1,2})\s*[:：点]\s*(\d{0,2})?\s*(?:到|至|-|~|—)\s*(\d{1,2})\s*[:：点]\s*(\d{0,2})?/);
        var outQ = [];
        if (qv !== null) outQ.push({ kind: 'quietEnabled', value: qv, extra: {} });
        if (tr) {
          var qs = parseTimeToken(tr[1], tr[2]); var qe = parseTimeToken(tr[3], tr[4]);
          if (!qs || !qe) return err('ambiguous', '免打扰时段格式无法识别，请使用例如 22:00 到 07:30。', 'reminder');
          outQ.push({ kind: 'quietStart', value: qs, extra: {} }, { kind: 'quietEnd', value: qe, extra: {} });
        }
        if (outQ.length) return many(outQ);
        return err('ambiguous', '免打扰是想开启还是关闭？也可以说明时段，例如「22:00 到 07:30 免打扰」。', 'reminder');
      }
      if (/(全部|所有|都).*提醒|提醒.*(全部|所有)/.test(text) || /(关闭|开启|打开)(所有|全部)提醒/.test(text)) {
        return { intent: { kind: 'reminderAll', value: !/(关闭|关掉|停用|不要)/.test(text) } };
      }
      var rk = reminderTypeInText(text);
      if (rk) {
        var tm = text.match(/(\d{1,2})\s*[:：点时]\s*(\d{0,2})/);
        var timeStr = null;
        if (tm) {
          var mmv = tm[2];
          if (!mmv && /半/.test(text.slice(tm.index, tm.index + 6))) mmv = '30';
          timeStr = parseTimeToken(tm[1], mmv);
          if (!timeStr && /(改到|改为|设为|设置为|调整|调到|时间)/.test(text)) return err('ambiguous', '提醒时间格式无法识别，请使用例如 21:30。', 'reminder');
        }
        if (timeStr && /(改到|改为|设为|设置为|调整|调到|改|时间|[:：点时])/.test(text)) {
          return ok('reminderTime', timeStr, { type: rk, label: REMINDER_META[rk] });
        }
        var rv = /(关闭|关掉|停用|取消|不要)/.test(text) ? false : (/(开启|打开|启用|恢复)/.test(text) ? true : null);
        if (rv !== null) return ok('reminderType', rv, { type: rk, label: REMINDER_META[rk] });
        return err('ambiguous', '想开启、关闭还是修改「' + REMINDER_META[rk] + '」提醒的时间？', 'reminder');
      }
      if (/(关闭|开启|打开|调整|改).*提醒|提醒.*(关闭|开启|打开|调整)/.test(text)) {
        return err('ambiguous', '想调整哪一种提醒？现有：每日开始、任务提醒、学习提醒、晚间回顾。', 'reminder');
      }
    }
    // 10) 小黑偏好（不改变视觉样式，只改已有设置项）
    if (/(小黑|宠物)/.test(text) || /(安静陪伴|正常陪伴|活跃陪伴)/.test(text)) {
      var posM = text.match(/(右下|左下|右上|左上)/);
      if (posM && /(放|移|换|位置|到|在|去)/.test(text)) {
        var pk = posM[1] === '左下' ? 'bl' : (posM[1] === '右上' ? 'tr' : (posM[1] === '左上' ? 'tl' : 'br'));
        return ok('petPosition', pk);
      }
      if (/(标准大小|标准尺寸|正常大小)/.test(text)) return ok('petSize', 'md');
      if (/(小一点|缩小|变小|小号|小尺寸|小一些)/.test(text)) return ok('petSize', 'sm');
      if (/(大一点|放大|变大|大号|大尺寸|大一些)/.test(text)) return ok('petSize', 'lg');
      if (/(动画|动作)/.test(text)) {
        if (/(关闭|关掉|不要|停止|关)/.test(text)) return ok('petAnimation', 'off');
        if (/(低一点|减少|减弱|低)/.test(text)) return ok('petAnimation', 'low');
        if (/(活跃|高|丰富)/.test(text)) return ok('petAnimation', 'high');
        if (/(标准|正常|恢复)/.test(text)) return ok('petAnimation', 'normal');
      }
      if (/(安静|少说话|别打扰|少打扰|安静一点|安静点)/.test(text)) return ok('petMode', 'quiet');
      if (/(活跃|活泼|热情|积极一点)/.test(text)) return ok('petMode', 'active');
      if (/(正常陪伴|正常一点|恢复正常|普通陪伴|正常模式|正常)/.test(text)) return ok('petMode', 'normal');
      if (/(隐藏|关闭|关掉|不要|去掉|收起|藏起来)/.test(text)) return ok('petVisible', false);
      if (/(显示|开启|打开|恢复|放出来|出现)/.test(text)) return ok('petVisible', true);
      return err('ambiguous', '想怎么调整小黑？可以说「隐藏小黑」「显示小黑」「小黑安静一点」「小黑放到右下」。', 'reminder');
    }
    // 11) 减少 / 精简首页模块
    if (/(减少|精简|少一点|少一些|只保留|只留)/.test(text) && /模块/.test(text)) {
      var keepIds = null;
      if (/(只保留|只留|仅保留)/.test(text)) {
        var found = [];
        (D().MODULE_REGISTRY || []).forEach(function (m) {
          var names = [m.name].concat(BUILTIN_ALIASES[m.id] || []);
          if (names.some(function (n) { return text.indexOf(n) >= 0; })) found.push(m.id);
        });
        if (!found.length) return err('ambiguous', '想只保留哪些模块？请说出模块名称，例如「只保留待办和课表」。', 'home');
        keepIds = found;
      }
      return { intent: { kind: 'reduceModules', value: true, extra: { keep: keepIds } } };
    }
    // 12) 常用 / 固定模块
    if (/(常用|固定)/.test(text)) {
      var isCancelPin = /(取消|移除|解除|不要|删掉|去掉)/.test(text);
      var isAddPin = !isCancelPin && (/(设为|加入|加到|添加到|放到|放进|固定为|固定到|设成|变成|添加到|加到)/.test(text) || /(把|将).*(常用|固定)/.test(text));
      if (isCancelPin || isAddPin) {
        var entry = findCatalogEntryInText(text);
        if (!entry) {
          var cm = text.match(/(?:把|将)?\s*([^\s，,。]{1,12}?)\s*(?:设为|加入|加到|添加到|放到|放进|固定为|固定到|设成|变成)\s*(?:常用|固定)/) ||
            text.match(/(?:取消|移除|解除|去掉)\s*(?:常用|固定)?\s*([^\s，,。]{1,12})/);
          if (cm) entry = findCatalogEntryByName(cm[1]);
        }
        if (entry) return ok('pin', !isCancelPin, { entryId: entry.id, name: entry.name });
        return err('ambiguous', '想固定或取消哪个模块？请说出已有的模块名，例如「把课表设为常用」。', 'home');
      }
    }
    // 13) 内置模块启用 / 隐藏
    var builtinMatch = findBuiltinByName(text);
    var customMatch = findCustomByName(text);
    var hideVerb = /(关闭|关掉|隐藏|停用|禁用|不要|去掉|移除)/.test(text);
    var showVerb = /(开启|打开|启用|显示|恢复|加上)/.test(text);
    if ((builtinMatch || customMatch || /模块/.test(text)) && !/(常用|固定)/.test(text)) {
      if (hideVerb) {
        if (builtinMatch) return ok('builtin', false, { id: builtinMatch.id, name: builtinMatch.name });
        if (customMatch) return err('unsupported', '自定义模块「' + customMatch.name + '」暂时不能通过聊天隐藏，可以在模块页里管理；关闭入口不会删除它的历史记录。', 'home');
        if (/模块/.test(text)) return err('ambiguous', '想隐藏哪个模块？请说出模块名称，例如「隐藏娱乐模块」。', 'home');
      }
      if (showVerb) {
        if (builtinMatch) return ok('builtin', true, { id: builtinMatch.id, name: builtinMatch.name });
        if (customMatch) return { intent: { kind: 'noopReply', value: '自定义模块「' + customMatch.name + '」已经在你的模块里了。' } };
        if (/模块/.test(text)) return err('ambiguous', '想开启哪个模块？请说出模块名称，例如「显示课表模块」。', 'home');
      }
    }
    if (looksSettingClause(text)) {
      return err('unsupported', '我不太确定「' + text + '」对应哪项设置；可以换个说法，或到设置页里手动调整。', guessCat(text));
    }
    return null;
  }

  function parseRequest(raw) {
    var text = String(raw || '').trim();
    if (!text) return null;
    if (SENSITIVE_RE.test(text)) return { kind: 'sensitive' };
    if (!looksSettingLike(text)) return null;
    var clauses = splitClauses(text);
    var intents = [], errors = [];
    clauses.forEach(function (cl) {
      var r = parseClause(cl);
      if (!r) {
        if (looksSettingClause(cl)) errors.push({ type: 'unsupported', text: '我不太确定「' + cl + '」要修改哪项设置，可以换个说法，或到设置页手动调整。', cat: guessCat(cl) });
        return;
      }
      if (r.error) { errors.push(r.error); return; }
      if (r.intent) intents.push(r.intent);
      if (r.intents) r.intents.forEach(function (x) { intents.push(x); });
    });
    if (errors.length) {
      return { kind: 'clarify', text: errors[0].text, cat: errors[0].cat || '' };
    }
    if (!intents.length) {
      return { kind: 'clarify', text: '我暂时没有识别到可以修改的设置。可以说：把字体调大、切成纯白背景、隐藏娱乐模块、关闭晚间回顾提醒。', cat: '' };
    }
    return { kind: 'proposal', intents: intents };
  }

  /* ---------------- 从意向构建变更（含冲突/幂等检查） ---------------- */
  function expandIntents(intents) {
    var changes = [], errors = [], notes = [];
    var seen = {};
    function addChange(kind, extra, target) {
      var op = OPS[kind];
      if (!op) { errors.push('这项设置暂时不支持通过小智修改。'); return; }
      extra = extra || {};
      var key = kind + '|' + JSON.stringify(extra);
      var prev;
      try { prev = op.get(extra); } catch (e) { errors.push('读取当前设置失败：' + (e && e.message ? e.message : '接口不可用')); return; }
      if (seen[key]) {
        if (JSON.stringify(seen[key].target) !== JSON.stringify(target)) {
          errors.push('同一个设置出现了多个不同要求，请一次只说一个目标值。');
        }
        return;
      }
      if (JSON.stringify(prev) === JSON.stringify(target)) {
        notes.push(op.label(extra) + ' 当前已经是「' + op.format(target, extra) + '」');
        return;
      }
      var ch = {
        kind: kind, extra: extra, prev: prev, target: target,
        label: op.label(extra), fromLabel: op.format(prev, extra), toLabel: op.format(target, extra),
        cat: op.cat || ''
      };
      seen[key] = ch;
      changes.push(ch);
    }
    intents.forEach(function (it) {
      if (!it) return;
      if (it.kind === 'noopReply') { notes.push(String(it.value || '无需修改')); return; }
      if (it.kind === 'reminderAll') {
        var cfg = remB().config ? remB().config() : { types: {} };
        var any = false;
        ['morning', 'task', 'study', 'evening'].forEach(function (tk) {
          var cur = !!(cfg.types && cfg.types[tk] && cfg.types[tk].enabled);
          if (cur !== !!it.value) {
            any = true;
            addChange('reminderType', { type: tk, label: REMINDER_META[tk] }, !!it.value);
          }
        });
        if (!any) notes.push('提醒当前已经是' + (it.value ? '全部开启' : '全部关闭'));
        return;
      }
      if (it.kind === 'eveningCalm') {
        var calmBefore = changes.length;
        var cfgCalm = remB().config ? remB().config() : { types: {} };
        if (cfgCalm.types && cfgCalm.types.evening && cfgCalm.types.evening.enabled) {
          addChange('reminderType', { type: 'evening', label: REMINDER_META.evening }, false);
        }
        var qCalm = remB().quiet ? remB().quiet() : { enabled: true };
        if (qCalm && qCalm.enabled === false) addChange('quietEnabled', {}, true);
        if (changes.length === calmBefore) notes.push('晚上提醒已经比较安静（晚间回顾关闭且免打扰开启）');
        return;
      }
      if (it.kind === 'reduceModules') {
        var st = moduleB().get ? moduleB().get() : {};
        var reg = st.registry || [];
        var enabled = st.enabled || {};
        var keep = it.extra && it.extra.keep ? it.extra.keep.slice() : CORE_MODULE_IDS.slice();
        var targets = reg.filter(function (m) { return !!(enabled && enabled[m.id]) && keep.indexOf(m.id) < 0; });
        if (!targets.length) { notes.push('首页模块已经比较精简，没有需要自动关闭的模块'); return; }
        targets.forEach(function (m) { addChange('builtin', { id: m.id, name: m.name }, false); });
        return;
      }
      addChange(it.kind, it.extra || {}, it.value);
    });
    return { changes: changes, errors: errors, notes: notes };
  }

  function executeChange(ch, undo) {
    var op = OPS[ch.kind];
    if (!op) throw new Error('不支持的设置类型');
    var val = undo ? ch.prev : ch.target;
    var okSet = false;
    try { okSet = op.set(val, ch.extra || {}) === true; } catch (e) { throw new Error((e && e.message) ? e.message : '设置接口暂不可用'); }
    if (!okSet) throw new Error('设置未生效');
    var now = op.get(ch.extra || {});
    if (JSON.stringify(now) !== JSON.stringify(val)) throw new Error('设置未能保存');
    return true;
  }
  function applyChangeList(changes) {
    var applied = [];
    try {
      changes.forEach(function (ch) {
        executeChange(ch, false);
        applied.push(ch);
      });
      return { ok: true, applied: applied };
    } catch (e) {
      // 任一失败即回滚已应用的部分，保证原设置完整保留
      for (var i = applied.length - 1; i >= 0; i--) {
        try { executeChange(applied[i], true); } catch (_) {}
      }
      return { ok: false, error: (e && e.message) ? e.message : '设置失败', applied: [] };
    }
  }
  function undoChangeList(changes) {
    try {
      for (var i = changes.length - 1; i >= 0; i--) executeChange(changes[i], true);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e && e.message) ? e.message : '撤销失败' };
    }
  }
  function buildProposal(intents) {
    var ex = expandIntents(intents);
    if (ex.errors.length) return { kind: 'clarify', text: ex.errors[0], cat: '' };
    if (!ex.changes.length) {
      return { kind: 'reply', text: (ex.notes.length ? ex.notes.join('；') + '。' : '当前已经是这个设置，无需修改。') };
    }
    var parts = ex.changes.map(function (c) { return '将' + c.label + '设为「' + c.toLabel + '」'; });
    var summary = '准备' + parts.join('，并') + '。确认应用吗？';
    return { kind: 'proposal', changes: ex.changes, summary: summary, notes: ex.notes };
  }

  /* ---------------- 卡片渲染 ---------------- */
  function itemsHtml(changes) {
    return '<ul class="ai-set-list">' + (changes || []).map(function (c) {
      return '<li><span class="ai-set-label">' + esc(c.label) + '</span>：' + esc(c.fromLabel) + ' <span class="ai-set-arrow" aria-hidden="true">→</span> <strong>' + esc(c.toLabel) + '</strong></li>';
    }).join('') + '</ul>';
  }
  function cardHtml(s, id, isAgent) {
    if (!s) return '';
    if (s.kind === 'guidance') {
      return '<div class="ai-setting-card ai-setting-guidance" role="group" aria-label="设置指引">' +
        '<div class="ai-set-card-title">小智 · 设置指引</div>' +
        '<p class="ai-set-text">' + esc(s.text || '') + '</p>' +
        '<div class="ai-set-actions"><button type="button" class="glass-btn ai-set-btn" data-ai-setting-goto="' + esc(id) + '" data-cat="' + esc(s.cat || '') + '"' + (isAgent ? ' data-ai-agent="1"' : '') + '>去设置页</button></div>' +
      '</div>';
    }
    var st = s.status || 'pending';
    var statusLine = '';
    if (st === 'pending') statusLine = ((s.localHint ? s.localHint + ' ' : '') + '确认后才会应用；点「取消」不会修改任何设置。');
    else if (st === 'applied') statusLine = '已应用。' + (s.undoAvailable === false ? '这项设置不支持自动撤销。' : '可以点「撤销」恢复原设置，或去设置页查看。');
    else if (st === 'cancelled') statusLine = '已取消，未修改任何设置。';
    else if (st === 'undone') statusLine = '已撤销，已恢复修改前的设置。';
    else if (st === 'failed') statusLine = '应用失败：' + esc(s.error || '设置接口暂不可用') + '。原设置已保留。';
    var acts = '';
    if (st === 'pending') {
      acts = '<button type="button" class="glass-btn accent ai-set-btn" data-ai-setting-confirm="' + esc(id) + '"' + (isAgent ? ' data-ai-agent="1"' : '') + '>确认应用</button>' +
        '<button type="button" class="glass-btn ai-set-btn" data-ai-setting-cancel="' + esc(id) + '"' + (isAgent ? ' data-ai-agent="1"' : '') + '>取消</button>';
    } else if (st === 'applied') {
      if (s.undoAvailable !== false) acts += '<button type="button" class="glass-btn ai-set-btn" data-ai-setting-undo="' + esc(id) + '"' + (isAgent ? ' data-ai-agent="1"' : '') + '>撤销</button>';
      acts += '<button type="button" class="glass-btn ai-set-btn" data-ai-setting-goto="' + esc(id) + '" data-cat="' + esc(s.cat || '') + '"' + (isAgent ? ' data-ai-agent="1"' : '') + '>去设置页</button>';
    } else if (st === 'failed') {
      acts = '<button type="button" class="glass-btn ai-set-btn" data-ai-setting-goto="' + esc(id) + '" data-cat="' + esc(s.cat || '') + '"' + (isAgent ? ' data-ai-agent="1"' : '') + '>去设置页</button>';
    } else if (st === 'undone') {
      acts = '<button type="button" class="glass-btn ai-set-btn" data-ai-setting-goto="' + esc(id) + '" data-cat="' + esc(s.cat || '') + '"' + (isAgent ? ' data-ai-agent="1"' : '') + '>去设置页</button>';
    }
    return '<div class="ai-setting-card" data-ai-setting-card="' + esc(id) + '" role="group" aria-label="设置变更确认">' +
      '<div class="ai-set-card-head"><span class="ai-set-card-title">设置变更确认</span><span class="ai-set-status ai-set-status-' + esc(st) + '">' +
        (st === 'pending' ? '待确认' : st === 'applied' ? '已应用' : st === 'cancelled' ? '已取消' : st === 'undone' ? '已撤销' : '未应用') + '</span></div>' +
      itemsHtml(s.changes) +
      '<div class="ai-set-statusline" role="status">' + statusLine + '</div>' +
      (acts ? '<div class="ai-set-actions">' + acts + '</div>' : '') +
    '</div>';
  }
  window.__wrAiSettingCardHtml = function (msg) {
    if (!msg || !msg.aiSetting) return '';
    return cardHtml(msg.aiSetting, msg.id, false);
  };

  /* ---------------- 主对话处理 ---------------- */
  function handleSensitiveMain() {
    // 不保存用户敏感原文，也不发送给模型
    pushMain({
      id: uid('a_'), role: 'assistant', badge: '小智 · 隐私保护', createdAt: nowIso(),
      content: '涉及密码、API Key、账号凭证或备份口令的内容，请使用对应的专用设置表单处理；小智不会在聊天中接收、回显或保存这些内容，也不会把它们发送给模型。',
      aiSetting: { kind: 'guidance', id: uid('guide_'), cat: 'ai', text: '涉及密码、API Key、账号凭证或备份口令时，请到「我的」中对应的专用表单处理；小智不会接收、回显或保存这些内容，也不会发送给模型。' }
    });
  }
  function handleClarifyMain(text, parsed) {
    pushMain({ id: uid('u_'), role: 'user', content: text, createdAt: nowIso() });
    pushMain({
      id: uid('a_'), role: 'assistant', badge: '小智 · 设置助手', createdAt: nowIso(),
      content: parsed.text + '（未修改任何设置）',
      aiSetting: { kind: 'guidance', id: uid('guide_'), cat: parsed.cat || '', text: parsed.text }
    });
  }
  function handleReplyMain(text, replyText) {
    pushMain({ id: uid('u_'), role: 'user', content: text, createdAt: nowIso() });
    pushMain({ id: uid('a_'), role: 'assistant', badge: '小智 · 设置助手', createdAt: nowIso(), content: replyText });
  }
  function handleProposalMain(text, prop) {
    pushMain({ id: uid('u_'), role: 'user', content: text, createdAt: nowIso() });
    var id = uid('set_');
    var aiSetting = {
      kind: 'setting', id: id, status: 'pending', changes: prop.changes, summary: prop.summary,
      cat: chooseCat(prop.changes, text), undoAvailable: true, localHint: localModeHint(), createdAt: nowIso()
    };
    pushMain({
      id: id, role: 'assistant', badge: '小智 · 设置确认', createdAt: nowIso(),
      content: prop.summary, aiSetting: aiSetting
    });
  }
  function chooseCat(changes, text) {
    if (!changes || !changes.length) return guessCat(text || '');
    var counts = {};
    changes.forEach(function (c) { if (c.cat) counts[c.cat] = (counts[c.cat] || 0) + 1; });
    var best = changes[0].cat || '';
    var n = 0;
    Object.keys(counts).forEach(function (k) { if (counts[k] > n) { n = counts[k]; best = k; } });
    return best;
  }
  function handleMainCommand(text, parsed) {
    if (parsed.kind === 'sensitive') { handleSensitiveMain(); return; }
    if (parsed.kind === 'clarify') { handleClarifyMain(text, parsed); return; }
    if (parsed.kind === 'proposal') {
      var prop = buildProposal(parsed.intents);
      if (prop.kind === 'clarify') { handleClarifyMain(text, prop); return; }
      if (prop.kind === 'reply') { handleReplyMain(text, prop.text); return; }
      handleProposalMain(text, prop);
    }
  }
  function findMainMessage(id) {
    var arr = appB().getMessages ? appB().getMessages() : [];
    return arr.find(function (m) { return m && m.id === id; }) || null;
  }
  function updateMainMsg(id, patch) {
    if (appB().updateMessage) appB().updateMessage(id, patch);
  }
  function statusContent(status, summary, error) {
    if (status === 'applied') return '已应用设置：' + (summary || '已完成修改') + ' 需要的话可以点「撤销」恢复原设置。';
    if (status === 'cancelled') return '已取消，未修改任何设置。';
    if (status === 'undone') return '已撤销，设置已恢复到修改前。';
    if (status === 'failed') return '应用失败：' + (error || '设置接口暂不可用') + '。已保留原设置，未完成修改。';
    return summary || '';
  }
  function confirmMain(id) {
    var msg = findMainMessage(id);
    if (!msg || !msg.aiSetting || msg.aiSetting.kind !== 'setting') return;
    if (msg.aiSetting.status !== 'pending') return;
    var s = msg.aiSetting;
    var res = applyChangeList(s.changes || []);
    if (!res.ok) {
      s.status = 'failed'; s.error = res.error; s.undoAvailable = false;
      updateMainMsg(id, { aiSetting: s, content: statusContent('failed', s.summary, res.error) });
      return;
    }
    s.status = 'applied'; s.appliedAt = nowIso(); s.undoAvailable = true;
    updateMainMsg(id, { aiSetting: s, content: statusContent('applied', s.summary) });
  }
  function cancelMain(id) {
    var msg = findMainMessage(id);
    if (!msg || !msg.aiSetting || msg.aiSetting.kind !== 'setting') return;
    if (msg.aiSetting.status !== 'pending') return;
    var s = msg.aiSetting; s.status = 'cancelled';
    updateMainMsg(id, { aiSetting: s, content: statusContent('cancelled', s.summary) });
  }
  function undoMain(id) {
    var msg = findMainMessage(id);
    if (!msg || !msg.aiSetting || msg.aiSetting.kind !== 'setting') return;
    var s = msg.aiSetting;
    if (s.status !== 'applied' || s.undoAvailable === false) return;
    var res = undoChangeList(s.changes || []);
    if (!res.ok) {
      s.error = res.error;
      updateMainMsg(id, { aiSetting: s, content: '撤销失败：' + (res.error || '请稍后在设置页手动恢复') + '。' });
      return;
    }
    s.status = 'undone';
    updateMainMsg(id, { aiSetting: s, content: statusContent('undone', s.summary) });
  }
  function gotoSetting(cat) {
    try { if (appB().switchTab) appB().switchTab('settings'); } catch (_) {}
    var tries = 0;
    var tryJump = function () {
      tries++;
      var org = window.__wrSettingsOrg;
      if (org && typeof org.jumpToCategory === 'function' && document.getElementById('settings-org-shell')) {
        org.jumpToCategory(cat || '');
        return;
      }
      if (tries < 25) setTimeout(tryJump, 80);
    };
    setTimeout(tryJump, 60);
  }

  /* ---------------- 云面板（#wr-agent-form）基础支持 ---------------- */
  function agentMessagesEl() { return document.getElementById('wr-agent-messages'); }
  function appendAgentHtml(html) {
    var box = agentMessagesEl();
    if (!box) return null;
    var div = document.createElement('div');
    div.className = 'wr-agent-msg';
    div.innerHTML = html;
    box.appendChild(div);
    try { box.scrollTop = box.scrollHeight; } catch (_) {}
    return div;
  }
  function appendAgentText(role, text) {
    return appendAgentHtml('<div class="' + (role === 'user' ? 'wr-agent-msg-user' : 'wr-agent-msg-ai') + '">' + esc(text) + '</div>');
  }
  function renderAgentCard(prop) {
    appendAgentHtml('<div class="ai-setting-card-wrap">' + cardHtml(prop.setting, prop.id, true) + '</div>');
  }
  function refreshAgentCard(prop) {
    var el = document.querySelector('[data-ai-agent-card="' + prop.id + '"]');
    if (el) { el.innerHTML = cardHtml(prop.setting, prop.id, true); return; }
    // 找到包含 data-ai-setting-card 的最近包裹
    var btns = document.querySelectorAll('[data-ai-setting-card="' + prop.id + '"]');
    if (btns && btns.length) {
      for (var i = 0; i < btns.length; i++) btns[i].outerHTML = cardHtml(prop.setting, prop.id, true);
    }
  }
  function handleAgentCommand(text, parsed) {
    if (parsed.kind === 'sensitive') {
      appendAgentHtml('<div class="wr-agent-msg-ai">涉及密码、API Key、账号凭证或备份口令的内容，请使用对应的专用设置表单处理；小智不会在聊天中接收、回显或保存这些内容，也不会发送给模型。</div>');
      return;
    }
    appendAgentText('user', text);
    if (parsed.kind === 'clarify') {
      appendAgentText('assistant', parsed.text + '（未修改任何设置）');
      return;
    }
    var prop = buildProposal(parsed.intents);
    if (prop.kind === 'clarify') { appendAgentText('assistant', prop.text + '（未修改任何设置）'); return; }
    if (prop.kind === 'reply') { appendAgentText('assistant', prop.text); return; }
    var id = uid('set_');
    var setting = { kind: 'setting', id: id, status: 'pending', changes: prop.changes, summary: prop.summary, cat: chooseCat(prop.changes, text), undoAvailable: true, localHint: localModeHint(), createdAt: nowIso() };
    var rec = { id: id, setting: setting, summary: prop.summary };
    agentProposals[id] = rec;
    appendAgentText('assistant', prop.summary);
    renderAgentCard(rec);
  }
  function confirmAgent(id) {
    var rec = agentProposals[id];
    if (!rec || rec.setting.status !== 'pending') return;
    var res = applyChangeList(rec.setting.changes || []);
    if (!res.ok) { rec.setting.status = 'failed'; rec.setting.error = res.error; rec.setting.undoAvailable = false; appendAgentText('assistant', statusContent('failed', rec.summary, res.error)); }
    else { rec.setting.status = 'applied'; rec.setting.appliedAt = nowIso(); rec.setting.undoAvailable = true; appendAgentText('assistant', statusContent('applied', rec.summary)); }
    refreshAgentCard(rec);
  }
  function cancelAgent(id) {
    var rec = agentProposals[id];
    if (!rec || rec.setting.status !== 'pending') return;
    rec.setting.status = 'cancelled';
    appendAgentText('assistant', statusContent('cancelled', rec.summary));
    refreshAgentCard(rec);
  }
  function undoAgent(id) {
    var rec = agentProposals[id];
    if (!rec || rec.setting.status !== 'applied' || rec.setting.undoAvailable === false) return;
    var res = undoChangeList(rec.setting.changes || []);
    if (!res.ok) { appendAgentText('assistant', '撤销失败：' + (res.error || '请稍后在设置页手动恢复')); return; }
    rec.setting.status = 'undone';
    appendAgentText('assistant', statusContent('undone', rec.summary));
    refreshAgentCard(rec);
  }

  /* ---------------- 事件拦截与委托 ---------------- */
  // AI 页快捷建议：如命中设置/敏感命令，同样走确认/保护流程，不被普通对话直接发送
  window.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-ai-prompt]') : null;
    if (!btn) return;
    var text = String(btn.getAttribute('data-ai-prompt') || '').trim();
    if (!text) return;
    if (SENSITIVE_RE.test(text)) {
      e.preventDefault(); e.stopImmediatePropagation();
      handleSensitiveMain();
      return;
    }
    var parsed = parseRequest(text);
    if (!parsed) return;
    e.preventDefault(); e.stopImmediatePropagation();
    handleMainCommand(text, parsed);
  }, true);
  window.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || (form.id !== 'ai-chat-form' && form.id !== 'wr-agent-form')) return;
    if (form.id === 'wr-agent-form' && form.querySelector('.ai-setting-card')) { /* still parse */ }
    var input = form.id === 'ai-chat-form' ? document.getElementById('ai-chat-input') : document.getElementById('wr-agent-input');
    var text = String(input && input.value || '').trim();
    if (!text) return;
    if (SENSITIVE_RE.test(text)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (input) input.value = '';
      if (form.id === 'ai-chat-form') handleSensitiveMain();
      else {
        // 不记录用户原文，仅给通用提示
        appendAgentHtml('<div class="wr-agent-msg-ai">涉及密码、API Key、账号凭证或备份口令的内容，请使用对应的专用设置表单处理；小智不会在聊天中接收、回显或保存这些内容，也不会发送给模型。</div>');
      }
      return;
    }
    var parsed = parseRequest(text);
    if (!parsed) return; // 普通对话/记忆指令交给原有流程
    e.preventDefault();
    e.stopImmediatePropagation();
    if (input) input.value = '';
    if (form.id === 'ai-chat-form') handleMainCommand(text, parsed);
    else handleAgentCommand(text, parsed);
  }, true);

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var confirmBtn = t.closest('[data-ai-setting-confirm]');
    if (confirmBtn) {
      e.preventDefault(); e.stopPropagation();
      var idc = confirmBtn.getAttribute('data-ai-setting-confirm');
      if (confirmBtn.getAttribute('data-ai-agent') === '1' || agentProposals[idc]) confirmAgent(idc);
      else confirmMain(idc);
      return;
    }
    var cancelBtn = t.closest('[data-ai-setting-cancel]');
    if (cancelBtn) {
      e.preventDefault(); e.stopPropagation();
      var idd = cancelBtn.getAttribute('data-ai-setting-cancel');
      if (cancelBtn.getAttribute('data-ai-agent') === '1' || agentProposals[idd]) cancelAgent(idd);
      else cancelMain(idd);
      return;
    }
    var undoBtn = t.closest('[data-ai-setting-undo]');
    if (undoBtn) {
      e.preventDefault(); e.stopPropagation();
      var idu = undoBtn.getAttribute('data-ai-setting-undo');
      if (undoBtn.getAttribute('data-ai-agent') === '1' || agentProposals[idu]) undoAgent(idu);
      else undoMain(idu);
      return;
    }
    var gotoBtn = t.closest('[data-ai-setting-goto]');
    if (gotoBtn) {
      e.preventDefault(); e.stopPropagation();
      var cat = gotoBtn.getAttribute('data-cat') || '';
      if (!cat) {
        var idg = gotoBtn.getAttribute('data-ai-setting-goto');
        var gm = findMainMessage(idg);
        if (gm && gm.aiSetting && gm.aiSetting.cat) cat = gm.aiSetting.cat;
      }
      gotoSetting(cat);
      return;
    }
  });

  window.__wrAiSettingsBridge = {
    parse: function (text) {
      var p = parseRequest(text);
      if (!p) return null;
      if (p.kind === 'proposal') {
        var prop = buildProposal(p.intents);
        return prop;
      }
      return p;
    },
    sensitive: function (text) { return SENSITIVE_RE.test(String(text || '')); },
    applyProposal: function (prop) { return buildProposal(prop && prop.intents ? prop.intents : []); },
    handleText: function (text) {
      var parsed = parseRequest(text);
      if (!parsed) return { handled: false };
      handleMainCommand(text, parsed);
      return { handled: true, kind: parsed.kind };
    }
  };
})();
