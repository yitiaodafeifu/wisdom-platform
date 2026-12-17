/* 增量预加载（data.js 之后、app.js 之前执行）
   1) 移除一打开页面就弹出的职业表格：强制视为已选过职业，默认仍为上班族
   2) 向原站职业预设追加新职业（保持原有职业逻辑不变）
*/
(function () {
  'use strict';
  var D = window.WisdomData;
  if (!D) return;

  // 1) 不再弹出开场职业表格
  if (typeof D.loadState === 'function') {
    var origLoad = D.loadState;
    D.loadState = function () {
      var st = origLoad.apply(this, arguments);
      try { if (st && typeof st === 'object') st.occupationChosen = true; } catch (_) {}
      return st;
    };
  }

  // 2) 追加更多职业预设（原有 7 个职业保持不变）
  var extra = [
    {
      id: 'doctor', name: '医生 / 医护', icon: 'heart', color: '#C77B8C', desc: '值班排班、医学学习与久站健康提醒',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'medicine', 'sports', 'period', 'wardrobe', 'entertainment', 'work'],
      cardOrder: ['preset:doctor_shift', 'preset:doctor_study', 'preset:desk_health', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'medicine', 'meals', 'sports', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'medicine'],
      tasksTemplate: [{ title: '确认今日值班/排班与交接事项', priority: 1 }, { title: '学习 15 分钟医学知识/病例', priority: 2 }, { title: '喝水和拉伸，照顾久站身体', priority: 3 }]
    },
    {
      id: 'programmer', name: '程序员 / 开发', icon: 'note', color: '#3F7FA6', desc: '代码专注、技术学习与久坐健康',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment', 'work'],
      cardOrder: ['preset:code_focus', 'preset:tech_learning', 'preset:project_track', 'preset:desk_health', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [{ title: '完成一个 25 分钟代码专注块', priority: 1 }, { title: '记录今天解决的 1 个问题', priority: 2 }, { title: '起身拉伸与护眼', priority: 3 }]
    },
    {
      id: 'designer', name: '设计师', icon: 'star', color: '#C77BC4', desc: '设计灵感、作品集推进与客户沟通',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'entertainment', 'sports', 'medicine', 'period', 'wardrobe', 'work'],
      cardOrder: ['preset:design_inspiration', 'preset:portfolio', 'preset:client_followup', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'entertainment', 'sports', 'medicine', 'period', 'wardrobe'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [{ title: '收集 3 条设计灵感', priority: 1 }, { title: '推进作品集/当前稿 25 分钟', priority: 2 }, { title: '整理客户反馈与下一步', priority: 3 }]
    },
    {
      id: 'product', name: '产品 / 运营', icon: 'note', color: '#4A78C2', desc: '需求梳理、数据复盘与项目推进',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment', 'work'],
      cardOrder: ['preset:req_notes', 'preset:data_review', 'preset:project_track', 'preset:meeting_notes', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [{ title: '梳理今天最重要的需求/指标', priority: 1 }, { title: '记录一组关键数据或用户反馈', priority: 2 }, { title: '整理会议待办与跟进', priority: 3 }]
    },
    {
      id: 'finance', name: '财务 / 会计', icon: 'check', color: '#6B9B6E', desc: '账务核对、数据复盘与久坐健康',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment', 'work'],
      cardOrder: ['preset:finance_check', 'preset:data_review', 'preset:desk_health', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [{ title: '核对今日账务/报销单据', priority: 1 }, { title: '整理凭证与待跟进事项', priority: 2 }, { title: '记录今日支出或预算', priority: 3 }]
    },
    {
      id: 'sales', name: '销售 / 商务', icon: 'heart', color: '#C77B3F', desc: '客户跟进、数据复盘与会议纪要',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment', 'work'],
      cardOrder: ['preset:client_followup', 'preset:data_review', 'preset:meeting_notes', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [{ title: '跟进 1 位重点客户', priority: 1 }, { title: '记录今日沟通与承诺事项', priority: 2 }, { title: '复盘今日关键数据', priority: 3 }]
    },
    {
      id: 'media', name: '内容 / 媒体', icon: 'note', color: '#B56B66', desc: '内容选题、每周复盘与项目推进',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'entertainment', 'sports', 'medicine', 'period', 'wardrobe', 'work'],
      cardOrder: ['preset:content_topic', 'preset:project_track', 'preset:weekly_review', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'entertainment', 'sports', 'medicine', 'period', 'wardrobe'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [{ title: '记录 1 个内容选题', priority: 1 }, { title: '推进内容创作 25 分钟', priority: 2 }, { title: '整理素材与发布计划', priority: 3 }]
    },
    {
      id: 'civil', name: '公务员 / 事业单位', icon: 'check', color: '#60798C', desc: '每日计划、会议纪要与每周复盘',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment', 'work'],
      cardOrder: ['preset:daily_plan', 'preset:meeting_notes', 'preset:weekly_review', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [{ title: '列出今天最重要的 3 件事', priority: 1 }, { title: '整理会议/公文待办', priority: 2 }, { title: '下班前整理明日计划', priority: 3 }]
    }
  ];
  var tmpl = {
    doctor: '{name}医生/医护，今天 {pending} 项待办',
    programmer: '{name}，今天 {pending} 项待办',
    designer: '{name}，今天 {pending} 项待办',
    product: '{name}，今天 {pending} 项待办',
    finance: '{name}，今天 {pending} 项待办',
    sales: '{name}，今天 {pending} 项待办',
    media: '{name}，今天 {pending} 项待办',
    civil: '{name}，今天 {pending} 项待办'
  };
  if (Array.isArray(D.OCCUPATION_PRESETS)) {
    extra.forEach(function (o) {
      if (!D.OCCUPATION_PRESETS.some(function (x) { return x.id === o.id; })) {
        o.occupationId = o.id;
        o.welcomeTemplate = tmpl[o.id] || '{greeting}，{name}';
        D.OCCUPATION_PRESETS.push(o);
      }
    });
  }

  // 3) 让原站「我的 → 当前职业」点击新职业时也能自动生成对应的职业自定义模块
  var NEW_ROLE_MODULES = {
    doctor: [
      { id: 'doctor_shift', name: '值班排班', desc: '记录值班/排班与交接事项，避免遗漏。' },
      { id: 'doctor_study', name: '医学学习', desc: '记录病例学习、指南更新与继续教育。' },
      { id: 'desk_health', name: '久坐健康', desc: '提醒久坐拉伸、喝水与护眼。' }
    ],
    programmer: [
      { id: 'code_focus', name: '代码专注', desc: '记录一次无打扰的编码/调试专注块。' },
      { id: 'tech_learning', name: '技术学习', desc: '记录技术文档/课程学习与笔记。' },
      { id: 'project_track', name: '项目推进', desc: '记录项目关键进展或下一步动作。' },
      { id: 'desk_health', name: '久坐健康', desc: '提醒久坐拉伸、喝水与护眼。' }
    ],
    designer: [
      { id: 'design_inspiration', name: '设计灵感', desc: '收集灵感、参考与设计思考。' },
      { id: 'portfolio', name: '作品集推进', desc: '记录作品集/案例整理与输出进度。' },
      { id: 'client_followup', name: '客户跟进', desc: '记录客户沟通、承诺事项与下次跟进。' }
    ],
    product: [
      { id: 'req_notes', name: '需求梳理', desc: '梳理需求、优先级与验收标准。' },
      { id: 'data_review', name: '数据复盘', desc: '记录关键数据变化与复盘结论。' },
      { id: 'project_track', name: '项目推进', desc: '记录项目关键进展或下一步动作。' },
      { id: 'meeting_notes', name: '会议纪要', desc: '记录一次会议要点与后续行动，避免信息丢失。' }
    ],
    finance: [
      { id: 'finance_check', name: '账务核对', desc: '记录对账、报销或记账核对。' },
      { id: 'data_review', name: '数据复盘', desc: '记录关键数据变化与复盘结论。' },
      { id: 'desk_health', name: '久坐健康', desc: '提醒久坐拉伸、喝水与护眼。' }
    ],
    sales: [
      { id: 'client_followup', name: '客户跟进', desc: '记录客户沟通、承诺事项与下次跟进。' },
      { id: 'data_review', name: '数据复盘', desc: '记录关键数据变化与复盘结论。' },
      { id: 'meeting_notes', name: '会议纪要', desc: '记录一次会议要点与后续行动，避免信息丢失。' }
    ],
    media: [
      { id: 'content_topic', name: '内容选题', desc: '记录选题灵感、素材与发布计划。' },
      { id: 'project_track', name: '项目推进', desc: '记录项目关键进展或下一步动作。' },
      { id: 'weekly_review', name: '每周复盘', desc: '回顾本周完成与下周重点。' }
    ],
    civil: [
      { id: 'daily_plan', name: '每日计划', desc: '列出今天最重要的三件事与时间安排。' },
      { id: 'meeting_notes', name: '会议纪要', desc: '记录一次会议要点与后续行动，避免信息丢失。' },
      { id: 'weekly_review', name: '每周复盘', desc: '回顾本周完成与下周重点。' }
    ]
  };
  if (typeof D.buildOccupationPresetModules === 'function' && !D.__wrPresetBuilderPatched) {
    D.__wrPresetBuilderPatched = true;
    var origBuildPreset = D.buildOccupationPresetModules.bind(D);
    D.buildOccupationPresetModules = function (id) {
      var base = [];
      try { base = origBuildPreset(id) || []; } catch (_) { base = []; }
      var defs = NEW_ROLE_MODULES[id];
      if (Array.isArray(defs)) {
        defs.forEach(function (t) {
          if (base.some(function (m) { return m && m.presetId === t.id && m.occupationId === id; })) return;
          var plan = null;
          try {
            plan = D.buildCustomModulePlan({ name: t.name, category: 'auto', extra: t.desc, userGoal: t.desc });
          } catch (_) {}
          if (!plan) return;
          base.push({
            id: 'occ_' + id + '_' + t.id,
            presetId: t.id,
            occupationId: id,
            presetVersion: 2,
            name: t.name,
            icon: plan.icon || 'star',
            color: plan.color || '#0E7490',
            category: plan.category || '职业',
            goalInput: t.desc,
            plan: plan,
            checkIns: {},
            records: {},
            taskDone: {}
          });
        });
      }
      return base;
    };
  }

  // 4) 动态自定义职业预设：刷新后先注册，保证 app.js 启动时 getOccupationPreset / 首页预设 token 可用
  try {
    var rawState = localStorage.getItem('wisdom_platform_web_v1');
    if (rawState && Array.isArray(D.OCCUPATION_PRESETS)) {
      var savedState = JSON.parse(rawState);
      var customPresets = savedState && savedState.customOccupationPresets;
      if (customPresets && typeof customPresets === 'object') {
        var genericOrder = ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment', 'work'];
        Object.keys(customPresets).forEach(function (id) {
          var meta = customPresets[id];
          if (!meta || typeof meta !== 'object' || String(id).indexOf('custom_') !== 0) return;
          if (D.OCCUPATION_PRESETS.some(function (x) { return x.id === id; })) return;
          D.OCCUPATION_PRESETS.push({
            id: id,
            occupationId: id,
            name: String(meta.name || '自定义职业').slice(0, 40),
            icon: meta.icon || 'star',
            color: meta.color || '#6B57D6',
            desc: meta.desc || '自定义职业专属优先模块',
            moduleOrder: genericOrder.slice(),
            cardOrder: Array.isArray(meta.cardOrder) && meta.cardOrder.length ? meta.cardOrder.slice() : ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
            defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals'],
            welcomeTemplate: '{greeting}，{name}，今天 {pending} 项待办',
            isCustomDynamic: true
          });
        });
      }
    }
  } catch (_) {}
})();
