/* ==========================================================================
   自定义模块 2.0：一句话生成结构化配置 + 共享运行时组件
   - 本地规则与少量模板，离线可用；不调用外部生成服务、不执行模型/用户代码
   - 版本化配置 tool {version:2, name, purpose, kind, fields[], primaryAction, stats, target?}
   - 同一套核心组件用于「预览试填」与「正式模块详情」；示例数据只存在内存
   - 记录保存在原 CustomModule.entries 中，沿用现有保存/备份/账号隔离路径
   ========================================================================== */
(function () {
  'use strict';
  var VERSION = 2;
  var LIMITS = { name: 24, purpose: 160, fields: 12, label: 16, options: 12, optionLen: 20, textLen: 500, unit: 8 };
  var KIND_META = {
    words: { label: '单词复习', icon: 'note', legacyType: 'study', color: '#4C8C7A' },
    practice: { label: '练琴记录', icon: 'star', legacyType: 'record', color: '#0E7490' },
    savings: { label: '储蓄目标', icon: 'heart', legacyType: 'other', color: '#6B57D6' },
    record: { label: '日常记录', icon: 'note', legacyType: 'record', color: '#C08A52' },
    habit: { label: '打卡习惯', icon: 'check', legacyType: 'habit', color: '#6B9B6E' }
  };
  var KIND_ORDER = ['words', 'practice', 'savings', 'record', 'habit'];
  var FIELD_TYPES = ['text', 'number', 'date', 'select', 'checkbox'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function validDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function todayKey() { return dateKey(new Date()); }
  function uid(prefix) { return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6); }
  function clone(o) { try { return JSON.parse(JSON.stringify(o)); } catch (_) { return null; } }
  function toast(msg) { try { if (typeof window.__wrToast === 'function') window.__wrToast(msg); } catch (_) {} }
  function trimStr(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max || 200); }
  function meta(kind) { return KIND_META[kind] || KIND_META.record; }

  /* ---------------- 模板与本地生成 ---------------- */
  function templateFields(kind) {
    if (kind === 'words') return [
      { id: 'word', label: '词条', type: 'text', required: true, maxLength: 40 },
      { id: 'meaning', label: '释义', type: 'text', maxLength: 80 },
      { id: 'status', label: '掌握状态', type: 'select', options: ['新词', '复习中', '已掌握'], required: true },
      { id: 'note', label: '例句 / 备注', type: 'text', maxLength: 120 }
    ];
    if (kind === 'practice') return [
      { id: 'piece', label: '曲目', type: 'text', required: true, maxLength: 40 },
      { id: 'minutes', label: '练习时长', type: 'number', unit: '分钟', required: true },
      { id: 'stuck', label: '卡住的段落', type: 'text', maxLength: 120 },
      { id: 'nextTask', label: '下次练什么', type: 'text', maxLength: 120 }
    ];
    if (kind === 'savings') return [
      { id: 'amount', label: '存入金额', type: 'number', unit: '元', required: true },
      { id: 'date', label: '存入日期', type: 'date' },
      { id: 'note', label: '备注', type: 'text', maxLength: 60 }
    ];
    if (kind === 'habit') return [
      { id: 'title', label: '打卡事项', type: 'text', required: true, maxLength: 40 },
      { id: 'minutes', label: '时长', type: 'number', unit: '分钟' },
      { id: 'note', label: '备注', type: 'text', maxLength: 120 }
    ];
    return [
      { id: 'topic', label: '内容', type: 'text', required: true, maxLength: 80 },
      { id: 'amount', label: '数值', type: 'number' },
      { id: 'date', label: '日期', type: 'date' },
      { id: 'note', label: '备注', type: 'text', maxLength: 160 }
    ];
  }
  function templateStats(kind) {
    if (kind === 'words') return { rule: 'status', fieldId: 'status', label: '按词条掌握状态统计（不把重复复习计成新词）' };
    if (kind === 'practice') return { rule: 'piece_minutes', fieldId: 'minutes', groupFieldId: 'piece', label: '按曲目汇总真实练习分钟数' };
    if (kind === 'savings') return { rule: 'progress', fieldId: 'amount', label: '目标进度（已存 / 目标金额）' };
    if (kind === 'habit') return { rule: 'count', fieldId: 'title', label: '按记录次数统计' };
    return { rule: 'count', fieldId: 'topic', label: '按记录条数统计' };
  }
  function templatePrimary(kind) {
    if (kind === 'words') return { id: 'add_word', label: '添加单词', action: 'addEntry' };
    if (kind === 'practice') return { id: 'add_practice', label: '记录练习', action: 'addEntry' };
    if (kind === 'savings') return { id: 'add_deposit', label: '记录存入', action: 'addEntry' };
    if (kind === 'habit') return { id: 'add_checkin', label: '记一次打卡', action: 'addEntry' };
    return { id: 'add_entry', label: '记录一条', action: 'addEntry' };
  }
  function canonicalPrimaryLabel(kind, label) {
    var v = String(label == null ? '' : label).trim();
    // 旧版默认按钮名称迁移到各模块的真实动作名称；用户自定义名称保持不变
    if (kind === 'words' && (!v || /^(添加词条|新增词条|打卡|记录|添加)$/.test(v))) return '添加单词';
    if (kind === 'practice' && (!v || /^(记录本次练习|本次练习|打卡|记录练习内容|记录)$/.test(v))) return '记录练习';
    if (kind === 'savings' && (!v || /^(存入一笔|存一笔|打卡|记录|存入)$/.test(v))) return '记录存入';
    return v;
  }
  function defaultNameFor(kind) {
    return { words: '单词复习', practice: '练琴记录', savings: '储蓄目标', habit: '每日打卡', record: '日常记录' }[kind] || '我的模块';
  }
  function parseChineseNumber(s) {
    var map = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    var units = { '十': 10, '百': 100, '千': 1000 };
    var total = 0, section = 0, num = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch in map) num = map[ch];
      else if (ch in units) { if (num === 0 && ch === '十') num = 1; section += num * units[ch]; num = 0; }
      else if (ch === '万') { section += num; total += section * 10000; section = 0; num = 0; }
      else return NaN;
    }
    return total + section + num;
  }
  function parseAmount(text) {
    var t = String(text || '');
    var m = t.match(/(\d+(?:\.\d+)?)\s*(万|千|w|k)?/i);
    if (m) {
      var n = Number(m[1]);
      var u = (m[2] || '').toLowerCase();
      if (u === '万' || u === 'w') n *= 10000;
      else if (u === '千' || u === 'k') n *= 1000;
      if (n > 0 && n <= 999999999) return Math.round(n * 100) / 100;
    }
    var cm = t.match(/([零〇一二两三四五六七八九十百千万]+)\s*(?:元|块|万|千)?/);
    if (cm) {
      var cn = parseChineseNumber(cm[1]);
      if (isFinite(cn) && cn > 0) {
        if (/万/.test(cm[1])) { /* already multiplied by parser */ }
        return Math.round(cn * 100) / 100;
      }
    }
    return null;
  }
  function parseDeadline(text) {
    var t = String(text || '');
    var d = t.match(/(20\d{2})[-年\/.](\d{1,2})[-月\/.](\d{1,2})/);
    if (d) {
      var key = d[1] + '-' + pad2(Number(d[2])) + '-' + pad2(Number(d[3]));
      if (validDate(key)) return key;
    }
    var now = new Date();
    var y = now.getFullYear();
    if (/明年/.test(t)) y += 1;
    if (/后年/.test(t)) y += 2;
    if (/年底|年末|今年内|年前/.test(t) || /明年/.test(t) || /存/.test(t)) return y + '-12-31';
    return '';
  }
  function detectKind(text) {
    var t = String(text || '');
    if (/背单词|单词|词条|词汇|复习.*(词|单词)|老忘|易忘/.test(t)) return 'words';
    if (/练琴|钢琴|吉他|乐器|小提琴|古筝|练了多久|卡住.*段|下次练什么/.test(t)) return 'practice';
    if (/存.*(钱|元|块|万)|储蓄|存款|攒钱|目标金额|年底前存|存三万/.test(t)) return 'savings';
    if (/每天.*(打卡|坚持)|打卡习惯|每日习惯/.test(t)) return 'habit';
    return 'record';
  }
  function isVague(text) {
    return /^(记录|管理|打卡|跟踪|帮我记|工具|事情|日常|记录一下|管理一下|打卡一下|帮我记录)$/.test(String(text || '').trim());
  }
  function makeTool(kind, rawInput, opts) {
    opts = opts || {};
    var text = trimStr(rawInput, 200);
    var fields = opts.fields ? clone(opts.fields) : templateFields(kind);
    var tool = {
      version: VERSION,
      name: trimStr(opts.name || defaultNameFor(kind), LIMITS.name),
      purpose: trimStr(opts.purpose || text || ('用' + KIND_META[kind].label + '记录真实数据'), LIMITS.purpose),
      kind: kind,
      fields: fields,
      primaryAction: opts.primaryAction || templatePrimary(kind),
      stats: opts.stats || templateStats(kind),
      rawInput: text,
      source: 'local-rules',
      sourceLabel: '本地规则生成（离线可用）'
    };
    if (kind === 'savings') {
      var amt = opts.targetAmount != null ? Number(opts.targetAmount) : (parseAmount(text) || 10000);
      if (!isFinite(amt) || amt <= 0) amt = 10000;
      var dl = opts.deadline || parseDeadline(text) || ((new Date().getFullYear()) + '-12-31');
      tool.target = { amount: Math.round(amt * 100) / 100, deadline: validDate(dl) ? dl : (new Date().getFullYear() + '-12-31') };
    }
    if (kind === 'words') {
      tool.roles = { titleFieldId: 'word', statusFieldId: 'status' };
    } else if (kind === 'practice') {
      tool.roles = { pieceFieldId: 'piece', minutesFieldId: 'minutes', stuckFieldId: 'stuck', nextTaskFieldId: 'nextTask' };
    } else if (kind === 'savings') {
      tool.roles = { amountFieldId: 'amount', dateFieldId: 'date', noteFieldId: 'note' };
    }
    return tool;
  }
  function guessName(text, kind) {
    var t = String(text || '');
    if (kind === 'words') return /单词/.test(t) ? '单词复习' : '单词复习';
    if (kind === 'practice') return '练琴记录';
    if (kind === 'savings') return '储蓄目标';
    var m = t.match(/(?:每天|每日|记|记录|管理|练|背|喂|读|学)?\s*([^，。,\s]{2,10})/);
    var cand = m ? m[1].replace(/^(一下|每天|每日)/, '') : '';
    if (/喂猫/.test(t)) cand = '喂猫记录';
    if (/喂狗/.test(t)) cand = '喂狗记录';
    if (!cand) cand = '我的记录';
    return trimStr(cand, 12);
  }
  function generateDraft(input, opts) {
    opts = opts || {};
    var raw = trimStr(input, 200);
    if (!raw) return { ok: false, error: '请先描述你想做什么（至少写几个字）' };
    var kind = opts.kind || detectKind(raw);
    var fields = templateFields(kind);
    var tool = makeTool(kind, raw, { name: guessName(raw, kind), purpose: raw, fields: fields });
    if (isVague(raw) && !opts.skipQuestion && !opts.answered) {
      tool.question = { text: '你想主要记录什么信息？（例如：每次练习的时长、要复习的词条、目标金额）', allowSkip: true, skipLabel: '跳过，先用通用记录模板' };
      tool.kind = 'record';
      tool.fields = templateFields('record');
      tool.primaryAction = templatePrimary('record');
      tool.stats = templateStats('record');
      tool.roles = {};
      tool.name = '我的记录';
    }
    var v = validateTool(tool);
    if (!v.ok) {
      // 本地规则异常兜底：保留原文，用通用记录模板
      tool = makeTool('record', raw, { name: guessName(raw, 'record'), purpose: raw });
      v = validateTool(tool);
    }
    return { ok: true, tool: v.ok ? v.tool : tool, source: 'local-rules', sourceLabel: '本地规则生成（离线可用）', rawInput: raw };
  }

  /* ---------------- 校验 / 归一化 ---------------- */
  function validateTool(tool) {
    var errors = [];
    if (!tool || typeof tool !== 'object') return { ok: false, errors: ['草稿不是有效对象'], tool: null };
    var kind = String(tool.kind || '');
    if (KIND_ORDER.indexOf(kind) < 0) errors.push('不支持的模块类型');
    var name = trimStr(tool.name, LIMITS.name + 1);
    if (!name) errors.push('请填写模块名称');
    if (name.length > LIMITS.name) errors.push('模块名称不能超过 ' + LIMITS.name + ' 个字');
    var purpose = trimStr(tool.purpose, LIMITS.purpose + 1);
    if (purpose.length > LIMITS.purpose) errors.push('用途说明过长');
    var fields = Array.isArray(tool.fields) ? tool.fields : [];
    if (!fields.length) errors.push('至少需要一个字段');
    if (fields.length > LIMITS.fields) errors.push('字段数量不能超过 ' + LIMITS.fields + ' 个');
    var seen = {};
    var cleanFields = [];
    fields.forEach(function (f, idx) {
      if (!f || typeof f !== 'object') { errors.push('第 ' + (idx + 1) + ' 个字段无效'); return; }
      var id = String(f.id || '').trim();
      if (!/^[a-zA-Z][a-zA-Z0-9_]{1,31}$/.test(id)) errors.push('字段 ID 不合法：' + (id || '(空)'));
      if (seen[id]) errors.push('字段 ID 重复：' + id);
      seen[id] = true;
      var label = trimStr(f.label, LIMITS.label + 1);
      if (!label) errors.push('字段「' + id + '」缺少名称');
      if (label.length > LIMITS.label) errors.push('字段名称过长：' + label);
      var type = String(f.type || '');
      if (FIELD_TYPES.indexOf(type) < 0) errors.push('字段「' + label + '」类型不支持');
      var cf = { id: id, label: label, type: type };
      if (type === 'select') {
        var opts = Array.isArray(f.options) ? f.options.map(function (o) { return trimStr(o, LIMITS.optionLen + 1); }).filter(Boolean) : [];
        if (opts.length < 2) errors.push('单选字段「' + label + '」至少需要 2 个选项');
        if (opts.length > LIMITS.options) errors.push('单选字段「' + label + '」选项不能超过 ' + LIMITS.options + ' 个');
        if (opts.some(function (o) { return o.length > LIMITS.optionLen; })) errors.push('选项文字过长：' + label);
        cf.options = opts.slice(0, LIMITS.options);
      }
      if (type === 'text') {
        cf.maxLength = Math.max(1, Math.min(LIMITS.textLen, Number(f.maxLength) || 120));
      }
      if (type === 'number' || type === 'select') {
        if (f.unit != null && String(f.unit).trim()) {
          var unit = trimStr(f.unit, LIMITS.unit + 1);
          if (unit.length > LIMITS.unit) errors.push('单位过长：' + label);
          cf.unit = unit;
        }
      }
      if (f.required) cf.required = true;
      if (f.hidden) cf.hidden = true;
      cleanFields.push(cf);
    });
    var pa = tool.primaryAction && typeof tool.primaryAction === 'object' ? tool.primaryAction : null;
    var paLabel = pa ? canonicalPrimaryLabel(kind, trimStr(pa.label, 20)) : '';
    if (!paLabel) errors.push('需要主要操作按钮名称');
    var stats = tool.stats && typeof tool.stats === 'object' ? tool.stats : null;
    if (!stats || !stats.rule) errors.push('缺少统计规则');
    else {
      var fid = stats.fieldId;
      if (fid != null && fid !== '') {
        var target = cleanFields.filter(function (f) { return f.id === fid; })[0];
        if (!target) errors.push('统计规则引用了不存在的字段：' + fid);
        else if ((stats.rule === 'sum' || stats.rule === 'avg' || stats.rule === 'total_minutes' || stats.rule === 'piece_minutes' || stats.rule === 'progress' || stats.rule === 'total') && target.type !== 'number') {
          errors.push('统计规则与字段类型不兼容：' + fid + ' 不是数字字段');
        } else if (stats.rule === 'status' && target.type !== 'select') {
          errors.push('按状态统计需要单选字段：' + fid);
        }
      }
      if (kind === 'practice' && stats.rule === 'piece_minutes') {
        if (!stats.groupFieldId || !cleanFields.some(function (f) { return f.id === stats.groupFieldId; })) errors.push('按曲目统计需要选择曲目字段');
        if (!fid || !cleanFields.some(function (f) { return f.id === fid && f.type === 'number'; })) errors.push('按曲目统计需要兼容的分钟数字段');
      }
      if (kind === 'words' && stats.rule === 'status') {
        if (!fid || !cleanFields.some(function (f) { return f.id === fid && f.type === 'select'; })) errors.push('按词条状态统计需要掌握状态单选字段');
      }
      if (kind === 'savings') {
        if (stats.rule === 'progress' || stats.rule === 'total') {
          if (!fid || !cleanFields.some(function (f) { return f.id === fid && f.type === 'number'; })) errors.push('储蓄统计需要存入金额数字字段');
        }
      }
    }
    var target = null;
    if (kind === 'savings') {
      var ta = Number(tool.target && tool.target.amount);
      var td = String((tool.target && tool.target.deadline) || '');
      if (!isFinite(ta) || ta <= 0) errors.push('目标金额必须大于 0');
      if (!validDate(td)) errors.push('请填写有效的目标截止日期');
      target = { amount: Math.round((isFinite(ta) ? ta : 0) * 100) / 100, deadline: td };
    }
    if (errors.length) return { ok: false, errors: errors, tool: null };
    var out = {
      version: VERSION,
      name: name,
      purpose: purpose || ('记录' + name),
      kind: kind,
      fields: cleanFields,
      primaryAction: { id: trimStr(pa.id || 'primary', 32) || 'primary', label: paLabel || '记录一条', action: trimStr(pa.action || 'addEntry', 24) || 'addEntry' },
      stats: clone(stats),
      rawInput: trimStr(tool.rawInput || '', 200),
      source: 'local-rules',
      sourceLabel: '本地规则生成（离线可用）'
    };
    if (tool.question && tool.question.text) {
      out.question = { text: trimStr(tool.question.text, 120), allowSkip: true, skipLabel: trimStr(tool.question.skipLabel || '跳过', 24) };
    }
    if (target) out.target = target;
    if (tool.roles && typeof tool.roles === 'object') {
      out.roles = {};
      Object.keys(tool.roles).forEach(function (k) { if (seen[tool.roles[k]]) out.roles[k] = tool.roles[k]; });
    }
    return { ok: true, errors: [], tool: out };
  }
  function normalizeTool(tool) { var v = validateTool(tool); return v.ok ? v.tool : null; }

  /* ---------------- 字段与记录工具 ---------------- */
  function fieldById(tool, id) {
    return ((tool && tool.fields) || []).filter(function (f) { return f.id === id; })[0] || null;
  }
  function firstFieldOfType(tool, type, exclude) {
    return ((tool && tool.fields) || []).filter(function (f) { return f.type === type && (!exclude || exclude.indexOf(f.id) < 0); })[0] || null;
  }
  function roleId(tool, role, fallbackId, fallbackType) {
    var rid = tool && tool.roles && tool.roles[role];
    if (rid && fieldById(tool, rid)) return rid;
    if (fallbackId && fieldById(tool, fallbackId)) return fallbackId;
    var f = fallbackType ? firstFieldOfType(tool, fallbackType) : null;
    return f ? f.id : '';
  }
  function cleanValue(field, raw) {
    if (!field) return '';
    if (field.type === 'checkbox') return !!raw;
    if (field.type === 'number') {
      if (raw == null || String(raw).trim() === '') return '';
      var n = Number(raw);
      return isFinite(n) ? Math.round(n * 100) / 100 : '';
    }
    if (field.type === 'date') {
      var d = String(raw || '').trim();
      return validDate(d) ? d : '';
    }
    if (field.type === 'select') {
      var s = trimStr(raw, LIMITS.optionLen + 1);
      if ((field.options || []).indexOf(s) >= 0) return s;
      return (field.options && field.options[0]) || '';
    }
    return trimStr(raw, field.maxLength || 120);
  }
  function valuesFromPayload(tool, payload) {
    var vals = {};
    ((tool && tool.fields) || []).forEach(function (f) {
      if (Object.prototype.hasOwnProperty.call(payload || {}, f.id)) vals[f.id] = cleanValue(f, payload[f.id]);
    });
    return vals;
  }
  function entryDate(tool, values, payloadDate) {
    if (validDate(payloadDate)) return payloadDate;
    var dateId = roleId(tool, 'dateFieldId', 'date', 'date') || 'date';
    if (validDate(values && values[dateId])) return values[dateId];
    return todayKey();
  }
  function makeEntry(tool, payload, sample) {
    var values = valuesFromPayload(tool, payload);
    if (tool.kind === 'words') {
      var stId = roleId(tool, 'statusFieldId', 'status', 'select');
      if (stId) {
        var sf = fieldById(tool, stId);
        if (sf && (sf.options || []).length && !values[stId]) values[stId] = sf.options[0];
      }
    }
    if (tool.kind === 'practice') {
      var mId = roleId(tool, 'minutesFieldId', 'minutes', 'number');
      if (mId && values[mId] !== '' && values[mId] != null && Number(values[mId]) < 0) values[mId] = 0;
    }
    var now = new Date().toISOString();
    var e = { id: uid('cte'), date: entryDate(tool, values, payload && payload.__date), createdAt: now, updatedAt: now, values: values };
    if (tool.kind === 'words') { e.reviewCount = 0; e.lastReviewed = ''; }
    if (sample) e.sample = true;
    return e;
  }
  function sampleEntries(tool) {
    if (!tool) return [];
    var mk = function (p) { var e = makeEntry(tool, p, true); e.createdAt = new Date().toISOString(); return e; };
    if (tool.kind === 'words') {
      var stId = roleId(tool, 'statusFieldId', 'status', 'select');
      var opts = stId ? (fieldById(tool, stId) || {}).options || [] : [];
      var mastered = opts.filter(function (o) { return /掌握/.test(o); })[0] || '已掌握';
      var learning = opts.filter(function (o) { return !/掌握/.test(o) && /复习/.test(o); })[0] || opts[0] || '新词';
      var a = mk({ word: '示例词条', meaning: '示例释义（仅预览）', status: learning, note: '示例内容，不会保存' });
      var b = mk({ word: 'sample', meaning: '示例词（仅预览）', status: mastered, note: '示例内容，不会保存' });
      return [a, b];
    }
    if (tool.kind === 'practice') {
      return [mk({ piece: '示例曲目 A', minutes: 25, stuck: '第 12 小节过渡（示例）', nextTask: '慢练第 12 小节 3 遍（示例）' }),
              mk({ piece: '示例曲目 B', minutes: 15, stuck: '换把位（示例）', nextTask: '复习全曲（示例）' })];
    }
    if (tool.kind === 'savings') {
      return [mk({ amount: 5000, date: todayKey(), note: '示例存入（仅预览）' }), mk({ amount: 2500, date: todayKey(), note: '示例存入（仅预览）' })];
    }
    var firstText = firstFieldOfType(tool, 'text');
    var p1 = {}; if (firstText) p1[firstText.id] = '示例记录 1（仅预览）';
    var p2 = {}; if (firstText) p2[firstText.id] = '示例记录 2（仅预览）';
    return [mk(p1), mk(p2)];
  }

  /* ---------------- 纯状态变更（预览与正式共用） ---------------- */
  function applyAction(tool, entries, action, payload) {
    tool = normalizeTool(tool) || tool;
    entries = Array.isArray(entries) ? clone(entries) || [] : [];
    payload = payload || {};
    if (!tool) return { ok: false, error: '模块配置无效', entries: entries, tool: tool };
    if (action === 'addEntry') {
      var values = valuesFromPayload(tool, payload.values || payload);
      var reqErr = '';
      (tool.fields || []).forEach(function (f) {
        if (f.hidden) return;
        if (f.required && (values[f.id] === '' || values[f.id] == null)) reqErr = reqErr || ('请填写「' + f.label + '」');
      });
      if (reqErr) return { ok: false, error: reqErr, entries: entries, tool: tool };
      if (tool.kind === 'words') {
        var wId = roleId(tool, 'titleFieldId', 'word', 'text');
        var wVal = String(values[wId] || '').trim().toLowerCase();
        if (!wVal) return { ok: false, error: '请填写词条', entries: entries, tool: tool };
        if (entries.some(function (e) { return String((e.values || {})[wId] || '').trim().toLowerCase() === wVal; })) {
          return { ok: false, error: '该词条已存在；复习不会新增词条，可直接在列表中复习或标记掌握', entries: entries, tool: tool };
        }
      }
      if (tool.kind === 'savings') {
        var aId = roleId(tool, 'amountFieldId', 'amount', 'number');
        var amt = Number(values[aId]);
        if (!isFinite(amt) || amt <= 0) return { ok: false, error: '存入金额必须大于 0', entries: entries, tool: tool };
      }
      var e = makeEntry(tool, Object.assign({}, values, { __date: payload.date || (payload.values && payload.values.__date) }), false);
      if (payload.sample) e.sample = true;
      entries.push(e);
      return { ok: true, entries: entries, tool: tool, id: e.id };
    }
    if (action === 'updateEntry') {
      var id = String(payload.id || '');
      var idx = entries.findIndex(function (x) { return x.id === id; });
      if (idx < 0) return { ok: false, error: '记录不存在', entries: entries, tool: tool };
      var vals = valuesFromPayload(tool, payload.values || {});
      var reqErr2 = '';
      (tool.fields || []).forEach(function (f) {
        if (f.hidden) return;
        if (f.required && (vals[f.id] === '' || vals[f.id] == null)) reqErr2 = reqErr2 || ('请填写「' + f.label + '」');
      });
      if (reqErr2) return { ok: false, error: reqErr2, entries: entries, tool: tool };
      if (tool.kind === 'words') {
        var wId2 = roleId(tool, 'titleFieldId', 'word', 'text');
        var dup = entries.some(function (e, i) { return i !== idx && String((e.values || {})[wId2] || '').trim().toLowerCase() === String(vals[wId2] || '').trim().toLowerCase(); });
        if (dup) return { ok: false, error: '已有相同词条', entries: entries, tool: tool };
      }
      if (tool.kind === 'savings') {
        var aId2 = roleId(tool, 'amountFieldId', 'amount', 'number');
        if (!(Number(vals[aId2]) > 0)) return { ok: false, error: '存入金额必须大于 0', entries: entries, tool: tool };
      }
      var cur = entries[idx];
      cur.values = Object.assign({}, cur.values, vals);
      cur.updatedAt = new Date().toISOString();
      if (validDate(payload.date)) cur.date = payload.date;
      return { ok: true, entries: entries, tool: tool };
    }
    if (action === 'reviewWord') {
      var wid = String(payload.id || '');
      var w = entries.filter(function (x) { return x.id === wid; })[0];
      if (!w) return { ok: false, error: '词条不存在', entries: entries, tool: tool };
      w.reviewCount = (Number(w.reviewCount) || 0) + 1;
      w.lastReviewed = new Date().toISOString();
      var stId2 = roleId(tool, 'statusFieldId', 'status', 'select');
      var sf2 = stId2 ? fieldById(tool, stId2) : null;
      if (sf2 && (sf2.options || []).length) {
        var curStatus = String((w.values || {})[stId2] || '');
        var masteredOpt = sf2.options.filter(function (o) { return /掌握/.test(o); })[0];
        var learningOpt = sf2.options.filter(function (o) { return !/掌握/.test(o) && /复习/.test(o); })[0];
        if (curStatus !== masteredOpt && learningOpt) w.values[stId2] = learningOpt;
      }
      return { ok: true, entries: entries, tool: tool, entry: w };
    }
    if (action === 'markMastered') {
      var mid = String(payload.id || '');
      var mw = entries.filter(function (x) { return x.id === mid; })[0];
      if (!mw) return { ok: false, error: '词条不存在', entries: entries, tool: tool };
      var stId3 = roleId(tool, 'statusFieldId', 'status', 'select');
      var sf3 = stId3 ? fieldById(tool, stId3) : null;
      if (!sf3) return { ok: false, error: '缺少掌握状态字段', entries: entries, tool: tool };
      var masteredOpt2 = (sf3.options || []).filter(function (o) { return /掌握/.test(o); })[0] || '已掌握';
      mw.values[stId3] = masteredOpt2;
      mw.updatedAt = new Date().toISOString();
      return { ok: true, entries: entries, tool: tool };
    }
    if (action === 'reopenWord') {
      var rid = String(payload.id || '');
      var rw = entries.filter(function (x) { return x.id === rid; })[0];
      if (!rw) return { ok: false, error: '词条不存在', entries: entries, tool: tool };
      var stId4 = roleId(tool, 'statusFieldId', 'status', 'select');
      var sf4 = stId4 ? fieldById(tool, stId4) : null;
      if (sf4 && (sf4.options || []).length) {
        var learningOpt2 = (sf4.options || []).filter(function (o) { return !/掌握/.test(o); })[0] || sf4.options[0];
        rw.values[stId4] = learningOpt2;
        rw.updatedAt = new Date().toISOString();
      }
      return { ok: true, entries: entries, tool: tool };
    }
    if (action === 'deleteEntry') {
      var did = String(payload.id || '');
      var next = entries.filter(function (x) { return x.id !== did; });
      if (next.length === entries.length) return { ok: false, error: '记录不存在', entries: entries, tool: tool };
      return { ok: true, entries: next, tool: tool };
    }
    if (action === 'updateTarget') {
      if (tool.kind !== 'savings') return { ok: false, error: '该模块没有储蓄目标', entries: entries, tool: tool };
      var ta = Number(payload.amount);
      var td = String(payload.deadline || '');
      if (!isFinite(ta) || ta <= 0) return { ok: false, error: '目标金额必须大于 0', entries: entries, tool: tool };
      if (!validDate(td)) return { ok: false, error: '请选择有效的截止日期', entries: entries, tool: tool };
      tool.target = { amount: Math.round(ta * 100) / 100, deadline: td };
      return { ok: true, entries: entries, tool: tool };
    }
    return { ok: false, error: '不支持的操作', entries: entries, tool: tool };
  }

  /* ---------------- 统计 ---------------- */
  function statusOfWord(tool, entry) {
    var stId = roleId(tool, 'statusFieldId', 'status', 'select');
    return String((entry.values || {})[stId] || '');
  }
  function isMasteredStatus(s) { return /掌握/.test(String(s || '')); }
  function deriveStats(tool, entries) {
    tool = normalizeTool(tool) || tool || {};
    entries = Array.isArray(entries) ? entries : [];
    var kind = tool.kind || 'record';
    var out = { kind: kind, totalEntries: entries.length, statsLabel: (tool.stats && tool.stats.label) || '' };
    if (kind === 'words') {
      var stId = roleId(tool, 'statusFieldId', 'status', 'select');
      var wId = roleId(tool, 'titleFieldId', 'word', 'text');
      var counts = {};
      entries.forEach(function (e) { var s = String((e.values || {})[stId] || '未分类'); counts[s] = (counts[s] || 0) + 1; });
      var mastered = entries.filter(function (e) { return isMasteredStatus((e.values || {})[stId]); }).length;
      var totalWords = entries.length;
      out.totalWords = totalWords;
      out.mastered = mastered;
      out.waiting = totalWords - mastered;
      out.reviewedWords = entries.filter(function (e) { return Number(e.reviewCount) > 0; }).length;
      out.totalReviews = entries.reduce(function (a, e) { return a + (Number(e.reviewCount) || 0); }, 0);
      out.statusCounts = counts;
      out.waitingEntries = entries.filter(function (e) { return !isMasteredStatus((e.values || {})[stId]); });
      out.masteredEntries = entries.filter(function (e) { return isMasteredStatus((e.values || {})[stId]); });
      out.rule = tool.stats && tool.stats.rule || 'status';
      out.titleFieldId = wId;
      out.statusFieldId = stId;
    } else if (kind === 'practice') {
      var mId = roleId(tool, 'minutesFieldId', 'minutes', 'number');
      var pId = roleId(tool, 'pieceFieldId', 'piece', 'text');
      var nId = roleId(tool, 'nextTaskFieldId', 'nextTask', 'text');
      var sId = roleId(tool, 'stuckFieldId', 'stuck', 'text');
      var per = {};
      var order = [];
      var totalMin = 0;
      var validSessions = 0;
      entries.forEach(function (e) {
        var m = Number((e.values || {})[mId]);
        if (!isFinite(m) || m < 0) m = 0;
        var piece = String((e.values || {})[pId] || '未填写曲目').trim() || '未填写曲目';
        if (!(piece in per)) { per[piece] = { piece: piece, minutes: 0, sessions: 0 }; order.push(piece); }
        per[piece].minutes += m;
        per[piece].sessions++;
        totalMin += m;
        validSessions++;
      });
      out.minutesFieldId = mId; out.pieceFieldId = pId; out.nextTaskFieldId = nId; out.stuckFieldId = sId;
      out.totalMinutes = Math.round(totalMin * 10) / 10;
      out.sessions = validSessions;
      out.perPiece = order.map(function (k) { return per[k]; }).sort(function (a, b) { return b.minutes - a.minutes || a.piece.localeCompare(b.piece); });
      var sorted = entries.slice().sort(function (a, b) {
        var da = String(a.date || ''), db = String(b.date || '');
        if (da !== db) return db.localeCompare(da);
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
      out.latest = sorted[0] || null;
      out.lastNextTask = out.latest ? String((out.latest.values || {})[nId] || '').trim() : '';
      out.totalField = mId;
      out.rule = tool.stats && tool.stats.rule || 'piece_minutes';
    } else if (kind === 'savings') {
      var aId = roleId(tool, 'amountFieldId', 'amount', 'number');
      var target = Number(tool.target && tool.target.amount) || 0;
      var deadline = String(tool.target && tool.target.deadline) || '';
      var saved = 0;
      var trend = {};
      var sortedD = entries.slice().sort(function (a, b) {
        var da = String(a.date || ''), db = String(b.date || '');
        if (da !== db) return db.localeCompare(da);
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
      entries.forEach(function (e) {
        var a = Number((e.values || {})[aId]);
        if (!isFinite(a) || a <= 0) return;
        saved += a;
        var dk = validDate(e.date) ? e.date : todayKey();
        trend[dk] = (trend[dk] || 0) + a;
      });
      out.amountFieldId = aId;
      out.targetAmount = Math.round(target * 100) / 100;
      out.deadline = deadline;
      out.saved = Math.round(saved * 100) / 100;
      out.remaining = Math.max(0, Math.round((target - saved) * 100) / 100);
      out.progressPct = target > 0 ? Math.max(0, Math.min(100, Math.round(saved / target * 1000) / 10)) : 0;
      out.rawPct = target > 0 ? Math.round(saved / target * 1000) / 10 : 0;
      out.deposits = sortedD;
      out.trendMap = trend;
      out.rule = tool.stats && tool.stats.rule || 'progress';
      var dlDate = validDate(deadline) ? new Date(deadline + 'T00:00:00') : null;
      var t0 = new Date(todayKey() + 'T00:00:00');
      out.daysLeft = dlDate ? Math.round((dlDate - t0) / 86400000) : null;
    } else {
      var numField = firstFieldOfType(tool, 'number');
      var sum = 0, countNum = 0;
      entries.forEach(function (e) {
        if (numField) { var n = Number((e.values || {})[numField.id]); if (isFinite(n)) { sum += n; countNum++; } }
      });
      out.numericFieldId = numField ? numField.id : '';
      out.sum = Math.round(sum * 100) / 100;
      out.numericCount = countNum;
      out.rule = tool.stats && tool.stats.rule || 'count';
      out.latest = entries.slice().sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); })[0] || null;
    }
    return out;
  }
  function insightBullets(tool, stats) {
    var list = [];
    if (tool.kind === 'words') {
      list.push('词条总数按不重复词条记录数统计（' + stats.totalWords + ' 个）；复习只增加复习次数，不会把重复复习计成新词。');
      list.push('已掌握 ' + stats.mastered + ' 个，待复习 ' + stats.waiting + ' 个；累计复习 ' + stats.totalReviews + ' 次（覆盖 ' + stats.reviewedWords + ' 个词条）。');
      if (!stats.totalWords) list.push('还没有词条；点击「' + tool.primaryAction.label + '」添加第一个词条。');
    } else if (tool.kind === 'practice') {
      list.push('共记录 ' + stats.sessions + ' 次练习，真实累计 ' + stats.totalMinutes + ' 分钟（仅按实际填写的分钟字段汇总）。');
      if (stats.perPiece.length) list.push('按曲目：' + stats.perPiece.slice(0, 5).map(function (x) { return x.piece + ' ' + x.minutes + ' 分钟（' + x.sessions + ' 次）'; }).join('、') + '。');
      if (stats.lastNextTask) list.push('上次练习留下的下次任务：' + stats.lastNextTask + '。');
      if (!stats.sessions) list.push('还没有练习记录；点击「' + tool.primaryAction.label + '」记录第一次练习。');
    } else if (tool.kind === 'savings') {
      if (!stats.totalEntries) list.push('还没有存入记录，不绘制存入趋势；先点击「' + tool.primaryAction.label + '」记录第一笔。');
      else list.push('已记录存入 ' + stats.saved + ' 元；目标 ' + stats.targetAmount + ' 元，进度 ' + stats.progressPct + '%，剩余 ' + stats.remaining + ' 元。');
      if (stats.deadline) list.push('目标截止日期：' + stats.deadline + (stats.daysLeft != null ? ('（' + (stats.daysLeft >= 0 ? '剩余 ' + stats.daysLeft + ' 天' : '已过 ' + Math.abs(stats.daysLeft) + ' 天') + '）') : '') + '。仅统计本模块存入记录，不读取记账模块数据。');
      list.push('金额显示沿用全局「数字与金额隐私遮挡」设置；开启后页面文字中的金额会显示为 ***。');
    } else {
      list.push('共记录 ' + stats.totalEntries + ' 条；统计只基于本模块的真实记录，不使用示例数据。');
    }
    return list;
  }

  /* ---------------- 核心组件渲染（预览与正式详情同一组件） ---------------- */
  function fieldInputHtml(f, value, prefix) {
    var v = value == null ? '' : value;
    var id = prefix + '_' + f.id;
    var label = esc(f.label) + (f.required ? ' <span class="ct-req">*</span>' : '') + (f.unit ? '（' + esc(f.unit) + '）' : '');
    if (f.type === 'checkbox') {
      return '<label class="ct-form-field ct-check"><input type="checkbox" id="' + esc(id) + '" data-ct-field="' + esc(f.id) + '"' + (v ? ' checked' : '') + ' /> <span>' + label + '</span></label>';
    }
    if (f.type === 'select') {
      return '<label class="ct-form-field" for="' + esc(id) + '"><span>' + label + '</span><select class="glass-input" id="' + esc(id) + '" data-ct-field="' + esc(f.id) + '">' +
        (f.options || []).map(function (o) { return '<option value="' + esc(o) + '"' + (String(v) === String(o) ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') +
      '</select></label>';
    }
    var type = f.type === 'number' ? 'number' : (f.type === 'date' ? 'date' : 'text');
    var extra = type === 'number' ? ' step="any" inputmode="decimal"' : (f.type === 'text' ? ' maxlength="' + (f.maxLength || 120) + '"' : '');
    var ph = f.type === 'text' && /卡住/.test(f.label) ? ' placeholder="例如：第 12 小节"' : (f.type === 'text' && /下次/.test(f.label) ? ' placeholder="下次要练什么"' : '');
    return '<label class="ct-form-field" for="' + esc(id) + '"><span>' + label + '</span><input class="glass-input" type="' + type + '" id="' + esc(id) + '" data-ct-field="' + esc(f.id) + '" value="' + esc(v) + '"' + extra + ph + ' /></label>';
  }
  function entryValueText(tool, field, entry) {
    var v = (entry.values || {})[field.id];
    if (v == null || v === '') return '';
    if (field.type === 'checkbox') return v ? '是' : '否';
    if (field.type === 'number') return String(v) + (field.unit ? ' ' + field.unit : '');
    return String(v);
  }
  function visibleFields(tool) {
    return (tool.fields || []).filter(function (f) { return !f.hidden; });
  }
  function hiddenFields(tool) {
    return (tool.fields || []).filter(function (f) { return f.hidden; });
  }
  function entrySummaryHtml(tool, entry, primaryFieldIds) {
    var vis = visibleFields(tool);
    var main = vis.filter(function (f) { return !primaryFieldIds || primaryFieldIds.indexOf(f.id) < 0; });
    var parts = main.map(function (f) {
      var t = entryValueText(tool, f, entry);
      if (!t) return '';
      return '<span class="ct-kv"><em>' + esc(f.label) + '</em>' + esc(t) + '</span>';
    }).filter(Boolean);
    var hid = hiddenFields(tool).map(function (f) {
      var t = entryValueText(tool, f, entry);
      if (!t) return '';
      return '<span class="ct-kv ct-kv-hidden"><em>' + esc(f.label) + '（已隐藏）</em>' + esc(t) + '</span>';
    }).filter(Boolean);
    return (parts.length ? '<div class="ct-kv-row">' + parts.join('') + '</div>' : '') + (hid.length ? '<div class="ct-kv-row ct-kv-hidden-row" title="已隐藏字段仍保留历史值">' + hid.join('') + '</div>' : '');
  }
  function renderCoreShell(tool, entries, state, opts) {
    opts = opts || {};
    var kind = tool.kind || 'record';
    var preview = !!opts.preview;
    var stats = deriveStats(tool, entries);
    var hs = entrySummaryHtml;
    var primaryFieldId = kind === 'words' ? roleId(tool, 'titleFieldId', 'word') : (kind === 'practice' ? roleId(tool, 'pieceFieldId', 'piece') : (kind === 'savings' ? roleId(tool, 'amountFieldId', 'amount') : ''));
    var visible = visibleFields(tool);
    var formFields = visible;
    var formOpen = !!state.formOpen;
    var editing = state.editingId || '';
    var editingEntry = editing ? entries.filter(function (e) { return e.id === editing; })[0] : null;
    var formTitle = editing ? '修改记录' : tool.primaryAction.label;
    // 顶部统计 + 主操作
    var statsHtml = '';
    if (kind === 'words') {
      statsHtml = '<div class="ct-stats">' +
        '<div class="ct-stat"><span>词条总数</span><strong>' + stats.totalWords + '</strong><small>不重复词条，不含重复复习</small></div>' +
        '<div class="ct-stat"><span>已掌握</span><strong>' + stats.mastered + '</strong><small>按词条掌握状态统计</small></div>' +
        '<div class="ct-stat"><span>待复习</span><strong>' + stats.waiting + '</strong><small>新词 + 复习中</small></div>' +
        '<div class="ct-stat"><span>累计复习</span><strong>' + stats.totalReviews + ' 次</strong><small>覆盖 ' + stats.reviewedWords + ' 个词条</small></div>' +
      '</div>';
    } else if (kind === 'practice') {
      statsHtml = '<div class="ct-stats">' +
        '<div class="ct-stat"><span>累计练习</span><strong>' + stats.totalMinutes + ' 分钟</strong><small>' + stats.sessions + ' 次真实记录</small></div>' +
        '<div class="ct-stat"><span>练习曲目</span><strong>' + stats.perPiece.length + ' 首</strong><small>按曲目汇总真实时长</small></div>' +
        '<div class="ct-stat"><span>上次练习</span><strong>' + (stats.latest ? esc(String(stats.latest.date || '')) : '—') + '</strong><small>' + (stats.latest ? esc(String((stats.latest.values || {})[roleId(tool, 'pieceFieldId', 'piece')] || '未填写曲目')) : '暂无记录') + '</small></div>' +
        '<div class="ct-stat"><span>下次任务</span><strong>' + (stats.lastNextTask ? '已留下' : '未填写') + '</strong><small>首屏优先显示</small></div>' +
      '</div>';
    } else if (kind === 'savings') {
      statsHtml = '<div class="ct-stats">' +
        '<div class="ct-stat"><span>已存入</span><strong>' + stats.saved + ' 元</strong><small>' + stats.totalEntries + ' 笔存入记录</small></div>' +
        '<div class="ct-stat"><span>目标金额</span><strong>' + stats.targetAmount + ' 元</strong><small>截止 ' + esc(stats.deadline || '未设置') + '</small></div>' +
        '<div class="ct-stat"><span>剩余</span><strong>' + stats.remaining + ' 元</strong><small>进度 ' + stats.progressPct + '%</small></div>' +
        '<div class="ct-stat"><span>截止日期</span><strong>' + (stats.daysLeft == null ? '—' : (stats.daysLeft >= 0 ? '剩余 ' + stats.daysLeft + ' 天' : '已过 ' + Math.abs(stats.daysLeft) + ' 天')) + '</strong><small>按本地日期计算</small></div>' +
      '</div>';
    } else {
      statsHtml = '<div class="ct-stats">' +
        '<div class="ct-stat"><span>记录总数</span><strong>' + stats.totalEntries + ' 条</strong><small>真实记录</small></div>' +
        (stats.numericFieldId ? '<div class="ct-stat"><span>数值合计</span><strong>' + stats.sum + '</strong><small>' + tool.fields.filter(function (f) { return f.id === stats.numericFieldId; })[0].label + '</small></div>' : '') +
        '<div class="ct-stat"><span>最近记录</span><strong>' + (stats.latest ? esc(String(stats.latest.date || '')) : '—') + '</strong><small>' + (stats.latest ? '已保存' : '暂无') + '</small></div>' +
      '</div>';
    }
    var primaryCount = stats.totalEntries;
    var primaryBtnLabel = formOpen ? '收起表单' : tool.primaryAction.label;
    var primaryRow = '<div class="ct-primary-row">' +
        '<button type="button" class="glass-btn accent ct-primary-btn" data-ct-primary aria-expanded="' + (formOpen ? 'true' : 'false') + '">' + (formOpen ? '收起表单' : esc(tool.primaryAction.label)) + '</button>' +
        (kind === 'savings' ? '<button type="button" class="glass-btn ct-secondary-btn" data-ct-edit-target>编辑目标金额 / 截止日期</button>' : '') +
        '<span class="ct-muted" data-ct-stat-rule>主要统计：' + esc((tool.stats && tool.stats.label) || '—') + '</span>' +
        (preview ? '<span class="ct-sample-badge">' + esc(badgeText) + '</span>' : '') +
      '</div>';
    var feedbackHtml = state.feedback
      ? '<div class="ct-feedback' + (state.feedbackKind === 'error' ? ' is-error' : '') + '" data-ct-feedback role="status" aria-live="polite">' + esc(state.feedback) + '</div>'
      : '';
    // 表单
    var formHtml = '';
    if (formOpen) {
      var vals = editingEntry ? editingEntry.values : {};
      var dateVal = editingEntry ? editingEntry.date : (state.formDate || todayKey());
      var hasDateField = formFields.some(function (f) { return f.type === 'date'; });
      formHtml = '<form class="ct-entry-form" data-ct-form novalidate>' +
        '<div class="ct-form-title">' + esc(formTitle) + (editing ? '（' + esc(editingEntry ? editingEntry.date : '') + '）' : '') + '</div>' +
        (hasDateField ? '' : '<label class="ct-form-field"><span>日期</span><input class="glass-input" type="date" data-ct-entry-date value="' + esc(dateVal) + '" /></label>') +
        '<div class="ct-form-grid">' + formFields.map(function (f) {
          var fv = vals[f.id];
          if (f.type === 'date' && (fv == null || fv === '')) fv = editingEntry ? editingEntry.date : (state.formDate || todayKey());
          return fieldInputHtml(f, fv, 'ctf');
        }).join('') + '</div>' +
        '<div class="ct-error" data-ct-error role="alert" hidden></div>' +
        '<div class="ct-form-actions"><button type="submit" class="glass-btn accent">' + (editing ? '保存修改' : '保存记录') + '</button>' +
        '<button type="button" class="glass-btn" data-ct-cancel-form>取消</button></div>' +
      '</form>';
    }
    if (state.targetEditOpen) {
      var tgt = tool.target || { amount: '', deadline: '' };
      formHtml += '<form class="ct-entry-form ct-target-form" data-ct-target-form novalidate>' +
        '<div class="ct-form-title">编辑储蓄目标</div>' +
        '<div class="ct-form-grid"><label class="ct-form-field"><span>目标金额（元）</span><input class="glass-input" type="number" step="any" min="0" data-ct-target-amount value="' + esc(tgt.amount) + '" /></label>' +
        '<label class="ct-form-field"><span>截止日期</span><input class="glass-input" type="date" data-ct-target-deadline value="' + esc(tgt.deadline || '') + '" /></label></div>' +
        '<div class="ct-error" data-ct-error role="alert" hidden></div>' +
        '<div class="ct-form-actions"><button type="submit" class="glass-btn accent">保存目标</button><button type="button" class="glass-btn" data-ct-cancel-target>取消</button></div>' +
      '</form>';
    }
    // 核心视图
    var viewHtml = '';
    if (kind === 'words') {
      var sortWaiting = stats.waitingEntries.slice().sort(function (a, b) {
        var ra = Number(a.reviewCount) || 0, rb = Number(b.reviewCount) || 0;
        if (ra !== rb) return ra - rb;
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });
      var allWords = entries.slice().sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
      var rowWord = function (e) {
        var status = statusOfWord(tool, e);
        var mastered = isMasteredStatus(status);
        var titleId = roleId(tool, 'titleFieldId', 'word', 'text');
        var meaningId = roleId(tool, 'meaningFieldId', 'meaning', 'text');
        var w = String((e.values || {})[titleId] || '未填写词条');
        var mean = String((e.values || {})[meaningId] || '');
        var delArmed = state.pendingDelete === e.id;
        return '<div class="ct-row ct-word-row' + (mastered ? ' is-mastered' : '') + '" data-ct-row="' + esc(e.id) + '">' +
          '<div class="ct-row-main"><div class="ct-row-title"><strong>' + esc(w) + '</strong><span class="ct-status' + (mastered ? ' done' : '') + '">' + esc(status || '未分类') + '</span></div>' +
          (mean ? '<div class="ct-row-sub">' + esc(mean) + '</div>' : '') +
          hs(tool, e, [titleId, meaningId, roleId(tool, 'statusFieldId', 'status')]) +
          '<div class="ct-row-meta">复习 ' + (Number(e.reviewCount) || 0) + ' 次' + (e.lastReviewed ? ' · 最近 ' + esc(String(e.lastReviewed).slice(0, 10)) : '') + '</div></div>' +
          '<div class="ct-row-actions">' +
            '<button type="button" class="mini-chip-btn primary" data-ct-action="reviewWord" data-ct-id="' + esc(e.id) + '">复习一次</button>' +
            (mastered ? '<button type="button" class="mini-chip-btn" data-ct-action="reopenWord" data-ct-id="' + esc(e.id) + '">重新加入复习</button>'
              : '<button type="button" class="mini-chip-btn" data-ct-action="markMastered" data-ct-id="' + esc(e.id) + '">标记掌握</button>') +
            '<button type="button" class="mini-chip-btn" data-ct-action="editEntry" data-ct-id="' + esc(e.id) + '">编辑</button>' +
            (delArmed ? '<button type="button" class="mini-chip-btn ct-danger" data-ct-confirm-delete="' + esc(e.id) + '">确认删除</button>'
              : '<button type="button" class="mini-chip-btn" data-ct-arm-delete="' + esc(e.id) + '">删除</button>') +
          '</div></div>';
      };
      viewHtml = '<div class="ct-core-view">' +
        '<div class="ct-view-head"><strong>待复习词条</strong><span class="ct-muted">先复习老忘的词；重复复习不会新增词条</span></div>' +
        (sortWaiting.length ? sortWaiting.map(rowWord).join('') : '<div class="ct-empty">当前没有待复习词条。' + (entries.length ? '所有词条都已标记掌握。' : '添加第一个词条后会出现在这里。') + '</div>') +
        (stats.masteredEntries.length ? '<details class="ct-mastered-list"><summary>已掌握词条（' + stats.masteredEntries.length + '）</summary>' + stats.masteredEntries.map(rowWord).join('') + '</details>' : '') +
        (entries.length ? '<div class="ct-muted ct-foot-note">共 ' + entries.length + ' 个不重复词条；词条列表与待复习列表使用同一份记录，不重复计数。</div>' : '') +
      '</div>';
    } else if (kind === 'practice') {
      var nextDraftBtn = (!preview && stats.latest && stats.lastNextTask)
        ? '<button type="button" class="mini-chip-btn ct-next-draft" data-ct-next-draft>把下次任务整理为待办草稿</button>'
        : '';
      var latestPieceForBanner = stats.latest ? String((stats.latest.values || {})[roleId(tool, 'pieceFieldId', 'piece')] || '未填写曲目') : '';
      var latestStuckForBanner = stats.latest ? String((stats.latest.values || {})[roleId(tool, 'stuckFieldId', 'stuck')] || '') : '';
      var lastBanner = stats.latest
        ? '<div class="ct-next-card" data-ct-next-card><div class="ct-next-label">上次留下的练习事项</div><div class="ct-next-task">上次曲目：' + esc(latestPieceForBanner) + '</div>' +
          '<div class="ct-next-segment">下一段：' + (stats.lastNextTask ? esc(stats.lastNextTask) : '上次没有填写下次任务') + '</div>' +
          '<div class="ct-next-meta">' + esc(String(stats.latest.date || '')) + (latestStuckForBanner ? ' · 卡住：' + esc(latestStuckForBanner) : '') + '</div>' + nextDraftBtn + '</div>'
        : '<div class="ct-next-card ct-next-empty"><div class="ct-next-label">上次留下的练习事项</div><div class="ct-next-task">还没有练习记录</div><div class="ct-next-meta">记录第一次练习后，这里会优先显示上次曲目和下一段要练什么。</div></div>';
      var pieceFieldIdForView = roleId(tool, 'pieceFieldId', 'piece', 'text');
      var pieceLabelForView = (fieldById(tool, pieceFieldIdForView) || {}).label || '曲目';
      var perHtml = stats.perPiece.length ? '<div class="ct-view-head"><strong>按' + esc(pieceLabelForView) + '统计（真实练习时长）</strong><span class="ct-muted">只汇总本模块练习记录</span></div><div class="ct-piece-list">' + stats.perPiece.map(function (x) {
        return '<div class="ct-piece"><strong>' + esc(x.piece) + '</strong><span>' + x.minutes + ' 分钟 · ' + x.sessions + ' 次</span></div>';
      }).join('') + '</div>' : '';
      var sessionsHtml = entries.slice().sort(function (a, b) {
        var da = String(a.date || ''), db = String(b.date || ''); if (da !== db) return db.localeCompare(da);
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      }).map(function (e) {
        var delArmed = state.pendingDelete === e.id;
        var pId = roleId(tool, 'pieceFieldId', 'piece');
        var mId = roleId(tool, 'minutesFieldId', 'minutes');
        return '<div class="ct-row" data-ct-row="' + esc(e.id) + '"><div class="ct-row-main"><div class="ct-row-title"><strong>' + esc(pieceLabelForView) + '：' + esc(String((e.values || {})[pId] || '未填写曲目')) + '</strong><span class="ct-status">' + esc(String((e.values || {})[mId] != null && (e.values || {})[mId] !== '' ? ((e.values || {})[mId] + ' 分钟') : '时长未填')) + '</span></div>' +
          '<div class="ct-row-meta">' + esc(String(e.date || '')) + '</div>' + hs(tool, e, [pId, mId]) + '</div>' +
          '<div class="ct-row-actions"><button type="button" class="mini-chip-btn" data-ct-action="editEntry" data-ct-id="' + esc(e.id) + '">编辑</button>' +
          (delArmed ? '<button type="button" class="mini-chip-btn ct-danger" data-ct-confirm-delete="' + esc(e.id) + '">确认删除</button>' : '<button type="button" class="mini-chip-btn" data-ct-arm-delete="' + esc(e.id) + '">删除</button>') +
          '</div></div>';
      }).join('');
      viewHtml = '<div class="ct-core-view">' + lastBanner + perHtml +
        '<div class="ct-view-head"><strong>练习记录</strong><span class="ct-muted">' + (entries.length ? '共 ' + entries.length + ' 次' : '暂无记录') + '</span></div>' +
        (entries.length ? sessionsHtml : '<div class="ct-empty">还没有练习记录。点击「' + esc(tool.primaryAction.label) + '」记下曲目、时长、卡住的段落和下次要练什么。</div>') +
      '</div>';
    } else if (kind === 'savings') {
      var progress = '<div class="ct-progress-card" data-ct-progress><div class="ct-progress-head"><strong>目标进度</strong><span>' + stats.progressPct + '%</span></div>' +
        '<div class="wr-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(stats.progressPct) + '" aria-label="储蓄目标进度"><i style="width:' + stats.progressPct + '%"></i></div>' +
        '<div class="ct-progress-meta">已存入 ' + stats.saved + ' 元 / 目标 ' + stats.targetAmount + ' 元 · 进度 ' + stats.progressPct + '%</div>' +
        '<div class="ct-progress-remaining">剩余目标：' + stats.remaining + ' 元 · 截止 ' + esc(stats.deadline || '未设置') + '</div></div>';
      var depRows = stats.deposits.map(function (e) {
        var delArmed = state.pendingDelete === e.id;
        var aId = roleId(tool, 'amountFieldId', 'amount');
        return '<div class="ct-row" data-ct-row="' + esc(e.id) + '"><div class="ct-row-main"><div class="ct-row-title"><strong>存入 ' + esc(String((e.values || {})[aId] != null && (e.values || {})[aId] !== '' ? ((e.values || {})[aId] + ' 元') : '金额未填')) + '</strong><span class="ct-status">' + esc(String(e.date || '')) + '</span></div>' +
          hs(tool, e, [aId]) + '</div><div class="ct-row-actions"><button type="button" class="mini-chip-btn" data-ct-action="editEntry" data-ct-id="' + esc(e.id) + '">编辑</button>' +
          (delArmed ? '<button type="button" class="mini-chip-btn ct-danger" data-ct-confirm-delete="' + esc(e.id) + '">确认删除</button>' : '<button type="button" class="mini-chip-btn" data-ct-arm-delete="' + esc(e.id) + '">删除</button>') +
          '</div></div>';
      }).join('');
      viewHtml = '<div class="ct-core-view">' + progress +
        '<div class="ct-view-head"><strong>存入记录</strong><span class="ct-muted">只统计本模块的存入记录，不读取记账数据</span></div>' +
        (entries.length ? depRows : '<div class="ct-empty">还没有存入记录，暂不绘制趋势。点击「' + esc(tool.primaryAction.label) + '」记录第一笔。</div>') +
      '</div>';
    } else {
      var rowGeneric = entries.slice().sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); }).map(function (e) {
        var delArmed = state.pendingDelete === e.id;
        var first = visibleFields(tool)[0];
        var title = first ? String((e.values || {})[first.id] || '未填写') : '记录';
        return '<div class="ct-row" data-ct-row="' + esc(e.id) + '"><div class="ct-row-main"><div class="ct-row-title"><strong>' + esc(title) + '</strong><span class="ct-status">' + esc(String(e.date || '')) + '</span></div>' + hs(tool, e, first ? [first.id] : []) + '</div>' +
          '<div class="ct-row-actions"><button type="button" class="mini-chip-btn" data-ct-action="editEntry" data-ct-id="' + esc(e.id) + '">编辑</button>' +
          (delArmed ? '<button type="button" class="mini-chip-btn ct-danger" data-ct-confirm-delete="' + esc(e.id) + '">确认删除</button>' : '<button type="button" class="mini-chip-btn" data-ct-arm-delete="' + esc(e.id) + '">删除</button>') +
          '</div></div>';
      }).join('');
      viewHtml = '<div class="ct-core-view"><div class="ct-view-head"><strong>最近记录</strong><span class="ct-muted">' + (entries.length ? '共 ' + entries.length + ' 条' : '暂无记录') + '</span></div>' +
        (entries.length ? rowGeneric : '<div class="ct-empty">还没有记录。点击「' + esc(tool.primaryAction.label) + '」记录第一条。</div>') + '</div>';
    }
    var previewText = opts.previewText || '预览试填：下方为示例数据，可自由试填；不会保存到任何模块或历史记录。';
    var badgeText = opts.previewBadgeText || '示例数据 · 仅预览不会保存';
    return '<div class="ct-core ct-kind-' + esc(kind) + (preview ? ' ct-preview' : ' ct-official') + '" data-ct-core>' +
      (preview ? '<div class="ct-preview-banner" role="note">' + esc(previewText) + '</div>' : '') +
      primaryRow + formHtml + feedbackHtml + viewHtml + statsHtml +
    '</div>';
  }

  function mount(container, opts) {
    if (!container) return null;
    opts = opts || {};
    var state = {
      entries: clone(opts.entries || []) || [],
      tool: clone(opts.tool) || null,
      formOpen: false, editingId: '', pendingDelete: '', targetEditOpen: false,
      feedback: '', feedbackKind: 'ok'
    };
    var preview = opts.mode === 'preview' || !!opts.preview;
    function callChange(extraTool, info) {
      if (typeof opts.onChange !== 'function') return true;
      try {
        var ret = opts.onChange(clone(state.entries) || [], clone(state.tool), extraTool, info || {});
        return ret !== false;
      } catch (_) { return false; }
    }
    function moduleName() { return String((state.tool && state.tool.name) || '模块'); }
    function setFeedback(msg, kind) { state.feedback = msg || ''; state.feedbackKind = kind || 'ok'; }
    function ensureFeedbackVisible() {
      if (!state.feedback) return;
      try {
        var fb = container.querySelector('[data-ct-feedback]');
        var sc = container.closest ? container.closest('#modal-body') : null;
        if (!fb || !sc) return;
        var r = fb.getBoundingClientRect(), sr = sc.getBoundingClientRect();
        if (r.top < sr.top + 4 || r.bottom > sr.bottom - 4) {
          sc.scrollTop = Math.max(0, sc.scrollTop + (r.top - sr.top) - 10);
        }
      } catch (_) {}
    }
    function draw() {
      container.innerHTML = renderCoreShell(state.tool, state.entries, state, { preview: preview, previewText: opts.previewText, previewBadgeText: opts.previewBadgeText });
      bind();
      ensureFeedbackVisible();
    }
    function errorMsg(msg) {
      var el = container.querySelector('.ct-entry-form .ct-error:not([hidden]), .ct-entry-form:last-of-type .ct-error');
      var all = container.querySelectorAll('.ct-error');
      var target = all[all.length - 1];
      if (target) { target.hidden = false; target.textContent = msg || '操作失败'; }
      else toast(msg || '操作失败');
    }
    function clearErr() {
      container.querySelectorAll('.ct-error').forEach(function (e) { e.hidden = true; e.textContent = ''; });
    }
    function readForm(fields) {
      var vals = {};
      (fields || []).forEach(function (f) {
        var el = container.querySelector('[data-ct-field="' + f.id + '"]');
        if (!el) return;
        if (f.type === 'checkbox') vals[f.id] = !!el.checked;
        else vals[f.id] = el.value;
      });
      return vals;
    }
    function bind() {
      var root = container.querySelector('[data-ct-core]');
      if (!root) return;
      var primary = root.querySelector('[data-ct-primary]');
      if (primary) primary.addEventListener('click', function () {
        clearErr(); setFeedback('');
        state.formOpen = !state.formOpen;
        if (!state.formOpen) { state.editingId = ''; state.formDate = ''; }
        else state.editingId = '';
        draw();
        if (state.formOpen) { try { var first = container.querySelector('[data-ct-form] [data-ct-field], [data-ct-form] [data-ct-entry-date]'); if (first) first.focus(); } catch (_) {} }
      });
      var editTargetBtn = root.querySelector('[data-ct-edit-target]');
      if (editTargetBtn) editTargetBtn.addEventListener('click', function () {
        clearErr(); setFeedback(''); state.targetEditOpen = !state.targetEditOpen; state.formOpen = false; state.editingId = ''; draw();
      });
      var cancelForm = root.querySelector('[data-ct-cancel-form]');
      if (cancelForm) cancelForm.addEventListener('click', function () { clearErr(); state.formOpen = false; state.editingId = ''; draw(); });
      var cancelTarget = root.querySelector('[data-ct-cancel-target]');
      if (cancelTarget) cancelTarget.addEventListener('click', function () { clearErr(); state.targetEditOpen = false; draw(); });
      var form = root.querySelector('[data-ct-form]');
      if (form) form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (form.__ctBusy || form.__ctDone) return;
        clearErr();
        var values = readForm(visibleFields(state.tool));
        var dateEl = form.querySelector('[data-ct-entry-date]');
        var df = visibleFields(state.tool).filter(function (f) { return f.type === 'date'; })[0];
        var payload = { values: values, date: dateEl ? dateEl.value : ((df && validDate(values[df.id])) ? values[df.id] : todayKey()) };
        if (preview) payload.sample = true;
        var action = state.editingId ? 'updateEntry' : 'addEntry';
        if (state.editingId) payload.id = state.editingId;
        var res = applyAction(state.tool, state.entries, action, payload);
        if (!res.ok) { errorMsg(res.error); return; }
        var prevEntries = state.entries, prevTool = state.tool;
        state.entries = res.entries; state.tool = res.tool || state.tool;
        if (preview) {
          state.formOpen = false; state.editingId = ''; state.formDate = '';
          draw(); return;
        }
        form.__ctBusy = true;
        var saved = callChange(false, { action: action, id: res.id || state.editingId || '' });
        if (!saved) {
          state.entries = prevEntries; state.tool = prevTool;
          form.__ctBusy = false;
          errorMsg('保存失败，已保留填写内容，请重试');
          return;
        }
        form.__ctDone = true;
        state.formOpen = false; state.editingId = ''; state.formDate = '';
        setFeedback(action === 'updateEntry' ? '已更新记录，可在历史记录查看' : ('已记入「' + moduleName() + '」，可在历史记录查看'), 'ok');
        draw();
      });
      var targetForm = root.querySelector('[data-ct-target-form]');
      if (targetForm) targetForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (targetForm.__ctBusy || targetForm.__ctDone) return;
        clearErr();
        var amtEl = targetForm.querySelector('[data-ct-target-amount]');
        var dlEl = targetForm.querySelector('[data-ct-target-deadline]');
        var res = applyAction(state.tool, state.entries, 'updateTarget', { amount: amtEl ? amtEl.value : '', deadline: dlEl ? dlEl.value : '' });
        if (!res.ok) { errorMsg(res.error); return; }
        var prevTool = state.tool, prevEntries = state.entries;
        state.tool = res.tool; state.entries = res.entries;
        if (preview) { state.targetEditOpen = false; draw(); return; }
        targetForm.__ctBusy = true;
        var saved = callChange(true, { action: 'updateTarget' });
        if (!saved) {
          state.tool = prevTool; state.entries = prevEntries;
          targetForm.__ctBusy = false;
          errorMsg('保存失败，已保留填写内容，请重试');
          return;
        }
        targetForm.__ctDone = true;
        state.targetEditOpen = false;
        setFeedback('已保存目标设置', 'ok');
        draw();
      });
      root.querySelectorAll('[data-ct-action]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          clearErr();
          var act = btn.getAttribute('data-ct-action');
          var id = btn.getAttribute('data-ct-id');
          if (act === 'editEntry') {
            var e = state.entries.filter(function (x) { return x.id === id; })[0];
            if (!e) return;
            setFeedback('');
            state.formOpen = true; state.editingId = id; state.formDate = e.date; state.targetEditOpen = false;
            draw();
            try { var first = container.querySelector('[data-ct-form] [data-ct-field]'); if (first) first.focus(); } catch (_) {}
            return;
          }
          if (btn.__ctBusy) return;
          var res = applyAction(state.tool, state.entries, act, { id: id });
          if (!res.ok) { toast(res.error || '操作失败'); return; }
          var prevEntries = state.entries, prevTool = state.tool;
          state.entries = res.entries; state.tool = res.tool || state.tool;
          if (preview) { draw(); return; }
          btn.__ctBusy = true;
          var saved = callChange(false, { action: act, id: id });
          if (!saved) {
            state.entries = prevEntries; state.tool = prevTool;
            btn.__ctBusy = false;
            setFeedback('保存失败，请重试', 'error');
            draw(); return;
          }
          var msg = ({ reviewWord: '已记录复习一次', reopenWord: '已重新加入待复习', markMastered: '已标记为掌握' })[act] || '已保存';
          setFeedback(msg, 'ok');
          draw();
        });
      });
      root.querySelectorAll('[data-ct-arm-delete]').forEach(function (btn) {
        btn.addEventListener('click', function () { setFeedback(''); state.pendingDelete = btn.getAttribute('data-ct-arm-delete'); draw(); });
      });
      root.querySelectorAll('[data-ct-confirm-delete]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (btn.__ctBusy) return;
          var id = btn.getAttribute('data-ct-confirm-delete');
          var res = applyAction(state.tool, state.entries, 'deleteEntry', { id: id });
          if (!res.ok) { toast(res.error || '删除失败'); return; }
          var prevEntries = state.entries;
          state.entries = res.entries; state.pendingDelete = '';
          if (preview) { draw(); return; }
          btn.__ctBusy = true;
          var saved = callChange(false, { action: 'deleteEntry', id: id });
          if (!saved) {
            state.entries = prevEntries; state.pendingDelete = id;
            btn.__ctBusy = false;
            setFeedback('删除失败，请重试', 'error');
            draw(); return;
          }
          setFeedback('已删除这条记录', 'ok');
          draw();
        });
      });
      var nextDraft = root.querySelector('[data-ct-next-draft]');
      if (nextDraft) nextDraft.addEventListener('click', function () {
        try {
          var st = deriveStats(state.tool, state.entries);
          if (!st.lastNextTask || !window.__wrInsights || typeof window.__wrInsights.openDraft !== 'function') { toast('当前没有可整理的练习任务'); return; }
          var srcDate = st.latest && st.latest.date ? st.latest.date : todayKey();
          window.__wrInsights.openDraft({
            title: '练琴下次任务 · 待办草稿', source: '练琴记录 · ' + srcDate + ' 留下的下次任务',
            why: '上次练习留下的内容：「' + st.lastNextTask + '」。只来自本模块的真实记录，可直接编辑；确认后才写入待办，取消不会写入。',
            target: 'todo', targetLabel: '待办',
            fields: [
              { name: 'title', label: '待办标题', value: ('练琴：' + st.lastNextTask).slice(0, 60) },
              { name: 'dueDate', label: '日期', type: 'date', value: todayKey() },
              { name: 'dueTime', label: '时间', type: 'time', value: '19:00' },
              { name: 'category', label: '分类', type: 'select', value: 'work', options: [{ value: 'work', label: '工作/学习' }, { value: 'life', label: '生活' }] },
              { name: 'priority', label: '优先级', type: 'select', value: '2', options: [{ value: '1', label: '高' }, { value: '2', label: '普通' }, { value: '3', label: '低' }] }
            ], note: '确认前不会创建待办；写入后可在结果中撤销。'
          });
        } catch (_) { toast('打开草稿失败，请重试'); }
      });
    }
    draw();
    return {
      getState: function () { return { tool: clone(state.tool), entries: clone(state.entries) }; },
      setTool: function (tool) { state.tool = clone(tool); draw(); },
      setEntries: function (entries) { state.entries = clone(entries || []) || []; draw(); },
      refresh: draw
    };
  }

  function fieldTypeLabelSimple(t) { return ({ text: '文本', number: '数字', date: '日期', select: '单选', checkbox: '勾选' })[t] || t; }
  function hasHistoryForField(entries, fieldId) {
    return (Array.isArray(entries) ? entries : []).some(function (e) {
      var v = e && e.values ? e.values[fieldId] : undefined;
      return v !== undefined && v !== null && v !== '' && v !== false;
    });
  }
  function diffTool(oldTool, newTool, entries) {
    var changes = [];
    var oldN = oldTool ? (normalizeTool(oldTool) || oldTool) : null;
    var newN = newTool || {};
    if (!oldN) {
      changes.push({ kind: 'add', text: '启用自定义模块 2.0 配置（旧打卡 / 计划 / 记录保持原样，不改写或补值）' });
      (newN.fields || []).forEach(function (f) { changes.push({ kind: 'add', text: '新增字段「' + f.label + '」（' + fieldTypeLabelSimple(f.type) + (f.unit ? ' · ' + f.unit : '') + '）' }); });
      if (newN.kind === 'savings' && newN.target) changes.push({ kind: 'stats', text: '设置储蓄目标：' + newN.target.amount + ' 元 / 截止 ' + newN.target.deadline });
      return changes;
    }
    if ((oldN.name || '') !== (newN.name || '')) changes.push({ kind: 'rename', text: '模块改名：「' + oldN.name + '」→「' + newN.name + '」' });
    var oldMap = {}; (oldN.fields || []).forEach(function (f) { oldMap[f.id] = f; });
    var newMap = {}; (newN.fields || []).forEach(function (f) { if (f && f.id) newMap[f.id] = f; });
    (oldN.fields || []).forEach(function (of) {
      var nf = newMap[of.id];
      if (!nf) { changes.push({ kind: 'hide', text: '隐藏字段「' + of.label + '」（保留历史值，可读）' }); return; }
      if ((of.label || '') !== (nf.label || '')) changes.push({ kind: 'rename', text: '字段改名：「' + of.label + '」→「' + nf.label + '」（保留稳定 ID：' + of.id + '）' });
      if (!!of.hidden !== !!nf.hidden) changes.push({ kind: nf.hidden ? 'hide' : 'show', text: (nf.hidden ? '隐藏' : '恢复显示') + '字段「' + (nf.label || of.label) + '」（历史值保留）' });
      if ((of.type || '') !== (nf.type || '') || String(of.unit || '') !== String(nf.unit || '')) {
        var hist = hasHistoryForField(entries, of.id);
        changes.push({ kind: 'type', text: (hist ? '字段「' + of.label + '」已有历史值，不直接改类型/单位 → 新建字段并保留原字段历史' : '修改字段「' + (nf.label || of.label) + '」类型/单位') });
      }
    });
    (newN.fields || []).forEach(function (nf) {
      if (nf && nf.id && !oldMap[nf.id]) changes.push({ kind: 'add', text: '新增字段「' + nf.label + '」（' + fieldTypeLabelSimple(nf.type) + (nf.unit ? ' · ' + nf.unit : '') + '；不替旧记录补值）' });
    });
    if (JSON.stringify(oldN.stats || {}) !== JSON.stringify(newN.stats || {})) changes.push({ kind: 'stats', text: '主要统计变更：「' + ((oldN.stats && oldN.stats.label) || '') + '」→「' + ((newN.stats && newN.stats.label) || '') + '」' });
    if ((oldN.primaryAction && oldN.primaryAction.label || '') !== (newN.primaryAction && newN.primaryAction.label || '')) changes.push({ kind: 'stats', text: '主要操作名称：「' + (oldN.primaryAction && oldN.primaryAction.label || '') + '」→「' + (newN.primaryAction && newN.primaryAction.label || '') + '」' });
    if (oldN.kind === 'savings' && JSON.stringify(oldN.target || {}) !== JSON.stringify(newN.target || {})) changes.push({ kind: 'stats', text: '储蓄目标变更：' + (oldN.target ? oldN.target.amount + ' 元 / ' + oldN.target.deadline : '未设置') + ' → ' + (newN.target ? newN.target.amount + ' 元 / ' + newN.target.deadline : '未设置') });
    return changes;
  }
  function sanitizeAdjustment(existingTool, proposedTool, entries) {
    entries = Array.isArray(entries) ? entries : [];
    var existingNorm = existingTool && Number(existingTool.version) === 2 ? (normalizeTool(existingTool) || clone(existingTool)) : null;
    if (!proposedTool || typeof proposedTool !== 'object') return { ok: false, errors: ['调整草稿无效'], changes: [], tool: null };
    var prop = clone(proposedTool);
    prop.version = VERSION;
    var oldFields = existingNorm ? (existingNorm.fields || []) : [];
    var oldMap = {}; oldFields.forEach(function (f) { oldMap[f.id] = f; });
    var hasHist = {}; oldFields.forEach(function (f) { hasHist[f.id] = hasHistoryForField(entries, f.id); });
    var propFields = Array.isArray(prop.fields) ? clone(prop.fields) : [];
    var proposedById = {}; propFields.forEach(function (f) { if (f && f.id) proposedById[f.id] = f; });
    var finalFields = [];
    var changes = [];
    var statsFieldSwap = {};
    var newSeq = 0;
    function freshId() {
      var id;
      do { newSeq++; id = 'f_' + Date.now().toString(36).slice(-4) + newSeq + Math.floor(Math.random() * 90 + 10); }
      while (oldMap[id] || proposedById[id] || finalFields.some(function (x) { return x.id === id; }));
      return id;
    }
    oldFields.forEach(function (oldF) {
      var pf = proposedById[oldF.id];
      if (!pf) {
        var hf = clone(oldF); hf.hidden = true; finalFields.push(hf);
        changes.push({ kind: 'hide', text: '隐藏字段「' + oldF.label + '」（保留历史值，历史记录仍可读）' });
        return;
      }
      var newF = clone(pf);
      newF.id = oldF.id;
      if ((newF.type || 'text') !== oldF.type || String(newF.unit || '') !== String(oldF.unit || '')) {
        if (hasHist[oldF.id]) {
          var nid = freshId();
          var nf = clone(newF); nf.id = nid;
          if (nf.label === oldF.label) nf.label = (oldF.label.slice(0, 12) + '（新）');
          if (nf.type === 'select' && (!Array.isArray(nf.options) || nf.options.length < 2)) nf.options = ['选项 1', '选项 2'];
          if (nf.type === 'text') nf.maxLength = nf.maxLength || 120;
          if (!(nf.type === 'number' || nf.type === 'select')) delete nf.unit;
          var kept = clone(oldF); kept.hidden = true;
          finalFields.push(nf); finalFields.push(kept);
          changes.push({ kind: 'type', text: '字段「' + oldF.label + '」已有历史值，不直接改类型/单位 → 新增字段「' + nf.label + '」（' + fieldTypeLabelSimple(nf.type) + (nf.unit ? ' · ' + nf.unit : '') + '），原字段隐藏并保留历史值可读' });
          if (prop.stats && prop.stats.fieldId === oldF.id) statsFieldSwap[oldF.id] = nid;
          return;
        }
        changes.push({ kind: 'type', text: '修改字段「' + (newF.label || oldF.label) + '」类型/单位（该字段暂无历史值）' });
      }
      if ((newF.label || '') !== (oldF.label || '')) changes.push({ kind: 'rename', text: '字段改名：「' + oldF.label + '」→「' + newF.label + '」（保留稳定 ID：' + oldF.id + '）' });
      if (!!oldF.hidden !== !!newF.hidden) {
        changes.push({ kind: newF.hidden ? 'hide' : 'show', text: (newF.hidden ? '隐藏字段「' : '恢复显示字段「') + (newF.label || oldF.label) + '」（保留历史值，历史记录仍可读）' });
      }
      finalFields.push(newF);
    });
    propFields.forEach(function (pf) {
      if (!pf || !pf.id || oldMap[pf.id]) return;
      var nf = clone(pf);
      if (finalFields.some(function (x) { return x.id === nf.id; })) nf.id = freshId();
      finalFields.push(nf);
      changes.push({ kind: 'add', text: '新增字段「' + nf.label + '」（ID：' + nf.id + '，' + fieldTypeLabelSimple(nf.type) + (nf.unit ? ' · ' + nf.unit : '') + '；不替旧记录补值）' });
    });
    prop.fields = finalFields;
    if (prop.stats && prop.stats.fieldId && statsFieldSwap[prop.stats.fieldId]) prop.stats.fieldId = statsFieldSwap[prop.stats.fieldId];
    if (prop.stats && prop.stats.groupFieldId && statsFieldSwap[prop.stats.groupFieldId]) prop.stats.groupFieldId = statsFieldSwap[prop.stats.groupFieldId];
    if (prop.roles && typeof prop.roles === 'object') {
      Object.keys(prop.roles).forEach(function (rk) { if (prop.roles[rk] && statsFieldSwap[prop.roles[rk]]) prop.roles[rk] = statsFieldSwap[prop.roles[rk]]; });
    }
    if (!existingNorm) {
      changes = [{ kind: 'add', text: '启用自定义模块 2.0 配置（旧打卡 / 计划 / 记录保持原样，不自动补值）' }];
      finalFields.forEach(function (f) { if (!f.hidden) changes.push({ kind: 'add', text: '新增字段「' + f.label + '」（' + fieldTypeLabelSimple(f.type) + (f.unit ? ' · ' + f.unit : '') + '）' }); });
      if (prop.kind === 'savings' && prop.target) changes.push({ kind: 'stats', text: '设置储蓄目标：' + prop.target.amount + ' 元 / 截止 ' + prop.target.deadline });
    } else {
      if ((prop.name || '') !== (existingNorm.name || '')) changes.unshift({ kind: 'rename', text: '模块改名：「' + existingNorm.name + '」→「' + prop.name + '」' });
      if (((prop.primaryAction && prop.primaryAction.label) || '') !== ((existingNorm.primaryAction && existingNorm.primaryAction.label) || '')) changes.push({ kind: 'stats', text: '主要操作名称：「' + ((existingNorm.primaryAction && existingNorm.primaryAction.label) || '') + '」→「' + ((prop.primaryAction && prop.primaryAction.label) || '') + '」' });
      var oldStats = existingNorm.stats || {}, newStats = prop.stats || {};
      if (oldStats.rule !== newStats.rule || oldStats.label !== newStats.label || oldStats.fieldId !== newStats.fieldId) changes.push({ kind: 'stats', text: '主要统计变更：「' + (oldStats.label || '') + '」→「' + (newStats.label || '') + '」' });
      if (existingNorm.kind === 'savings' && prop.kind === 'savings' && JSON.stringify(existingNorm.target || {}) !== JSON.stringify(prop.target || {})) changes.push({ kind: 'stats', text: '储蓄目标变更：' + (existingNorm.target ? existingNorm.target.amount + ' 元 / ' + existingNorm.target.deadline : '未设置') + ' → ' + (prop.target ? prop.target.amount + ' 元 / ' + prop.target.deadline : '未设置') });
    }
    var v = validateTool(prop);
    if (!v.ok) return { ok: false, errors: v.errors || ['调整后的配置无效'], changes: changes, tool: null };
    return { ok: true, tool: v.tool, changes: changes, entries: clone(entries) || [] };
  }
  function findFieldByLabelOrId(tool, name) {
    var n = String(name || '').trim().toLowerCase();
    if (!n) return null;
    var fs = tool.fields || [];
    for (var i = 0; i < fs.length; i++) {
      if (String(fs[i].label || '').trim().toLowerCase() === n || String(fs[i].id || '').toLowerCase() === n) return fs[i];
    }
    for (var j = 0; j < fs.length; j++) {
      if (String(fs[j].label || '').trim().toLowerCase().indexOf(n) >= 0) return fs[j];
    }
    return null;
  }
  function proposeModification(existingTool, entries, text) {
    var base = existingTool && Number(existingTool.version) === 2 ? (normalizeTool(existingTool) || clone(existingTool)) : clone(existingTool);
    if (!base) return { ok: false, error: '当前模块配置不可用', changes: [] };
    var raw = trimStr(text, 200);
    if (!raw) return { ok: false, error: '请先输入想怎么调整模块', changes: [] };
    var clauses = raw.split(/[；;，,]/).map(function (x) { return x.trim(); }).filter(Boolean);
    var working = clone(base);
    var allChangeTexts = [];
    var errors = [];
    clauses.forEach(function (clause) {
      var handled = false;
      // 1) stats
      var sm = clause.match(/^(?:主要)?统计(?:规则)?\s*(?:改成|改为|换成|用|按)\s*(.+)$/);
      if (sm) {
        handled = true;
        var want = sm[1];
        var nums = (working.fields || []).filter(function (f) { return f.type === 'number'; });
        var txts = (working.fields || []).filter(function (f) { return f.type === 'text'; });
        var sels = (working.fields || []).filter(function (f) { return f.type === 'select'; });
        var numId = (working.roles && working.roles.minutesFieldId) || (nums[0] && nums[0].id) || '';
        var amtId = (working.roles && working.roles.amountFieldId) || (nums[0] && nums[0].id) || '';
        var pieceId = (working.roles && working.roles.pieceFieldId) || (txts[0] && txts[0].id) || '';
        var statusId = (working.roles && working.roles.statusFieldId) || (sels[0] && sels[0].id) || '';
        if (/按曲目.*(分钟|时长)|曲目汇总|曲目时长/.test(want) && working.kind === 'practice') {
          working.stats = { rule: 'piece_minutes', fieldId: numId, groupFieldId: pieceId, label: '按曲目汇总真实练习分钟数' };
        } else if (/总分钟|总时长|总练习/.test(want) && working.kind === 'practice') {
          working.stats = { rule: 'total_minutes', fieldId: numId, label: '练习总分钟数' };
        } else if (/进度|目标/.test(want) && working.kind === 'savings') {
          working.stats = { rule: 'progress', fieldId: amtId, label: '目标进度（已存 / 目标金额）' };
        } else if (/累计|总额|总金额/.test(want) && working.kind === 'savings') {
          working.stats = { rule: 'total', fieldId: amtId, label: '累计存入金额' };
        } else if (/状态|掌握/.test(want) && working.kind === 'words') {
          working.stats = { rule: 'status', fieldId: statusId, label: '按词条掌握状态统计（不把重复复习计成新词）' };
        } else if (/次数|笔数|条数/.test(want)) {
          working.stats = { rule: 'count', fieldId: '', label: working.kind === 'practice' ? '按练习次数统计' : (working.kind === 'savings' ? '按存入笔数统计' : '按记录条数统计') };
        } else if (/合计|求和|数值/.test(want) && nums.length) {
          working.stats = { rule: 'sum', fieldId: nums[0].id, label: '按「' + nums[0].label + '」合计' };
        } else {
          errors.push('暂不支持这条统计调整：' + clause);
        }
        allChangeTexts.push(clause); return;
      }
      // 2) rename module
      if (/^(?:模块名|名称)/.test(clause) || /^把模块.*(改为|改成|改名)/.test(clause)) {
        var nm = clause.match(/(?:改为|改成|改名为|重命名为)\s*(.+)$/);
        if (nm) { working.name = trimStr(nm[1].replace(/^[「“"']|[」”"']$/g, ''), LIMITS.name); handled = true; allChangeTexts.push(clause); return; }
      }
      // 3) rename field
      var rm = clause.match(/^(?:把|将)?\s*(.+?)\s*(?:字段)?\s*(?:改名为|重命名为|改为|改成)\s*(.+)$/);
      if (rm) {
        var target = findFieldByLabelOrId(working, rm[1].replace(/^把|^将/, '').trim());
        if (target) {
          var nl = trimStr(rm[2].replace(/^[「“"']|[」”"']$/g, ''), LIMITS.label);
          if (!nl) errors.push('新字段名称为空'); else { target.label = nl; allChangeTexts.push(clause); }
          handled = true; return;
        }
      }
      // 4) hide/show
      var hm = clause.match(/^(?:先)?(?:隐藏|关闭)\s*(.+?)(?:字段)?$/);
      if (hm) {
        var hf = findFieldByLabelOrId(working, hm[1].trim());
        if (hf) { hf.hidden = true; handled = true; allChangeTexts.push(clause); return; }
        errors.push('找不到要隐藏的字段：' + hm[1]); handled = true; return;
      }
      var shm = clause.match(/^(?:恢复|显示)\s*(.+?)(?:字段)?$/);
      if (shm) {
        var sf = findFieldByLabelOrId(working, shm[1].trim());
        if (sf) { delete sf.hidden; handled = true; allChangeTexts.push(clause); return; }
        errors.push('找不到要显示的字段：' + shm[1]); handled = true; return;
      }
      // 5) add field
      var am = clause.match(/^(?:新增|添加|增加|加)\s*(?:一个|个|1\s*个)?\s*(.+?)(?:字段|栏位|这一项|项目)?$/);
      if (am) {
        handled = true;
        var label = trimStr(am[1].replace(/字段$/, ''), LIMITS.label);
        if (!label) { errors.push('请说明要新增的字段名称'); return; }
        if ((working.fields || []).some(function (f) { return f.label === label; })) { errors.push('已有同名字段：' + label); return; }
        var type = 'text', unit = '';
        if (/日期|哪一天/.test(label)) type = 'date';
        else if (/速度|频率|节拍/.test(label)) { type = 'number'; unit = 'BPM'; }
        else if (/分钟|时长|时间$/.test(label)) { type = 'number'; unit = '分钟'; }
        else if (/金额|花费|价格|预算|存入/.test(label)) { type = 'number'; unit = '元'; }
        else if (/次数|数量|页数|数值|分数|得分|体重|身高/.test(label)) type = 'number';
        else if (/是否|完成|已/.test(label)) type = 'checkbox';
        else if (/状态|类型|类别|等级/.test(label)) { type = 'select'; }
        var nid = 'f_' + Date.now().toString(36).slice(-4) + Math.floor(Math.random() * 900 + 100);
        while ((working.fields || []).some(function (f) { return f.id === nid; })) nid = 'f_' + Math.floor(Math.random() * 900000 + 100000).toString(36);
        var nf = { id: nid, label: label, type: type };
        if (type === 'number' && unit) nf.unit = unit;
        if (type === 'select') nf.options = ['选项 1', '选项 2'];
        if (type === 'text') nf.maxLength = 80;
        working.fields = (working.fields || []).concat([nf]);
        allChangeTexts.push(clause); return;
      }
      if (!handled) errors.push('暂未识别这条调整：' + clause);
    });
    if (errors.length) return { ok: false, error: errors[0], errors: errors, changes: [] };
    var sres = sanitizeAdjustment(base, working, entries || []);
    if (!sres.ok) return { ok: false, error: (sres.errors || ['调整后配置校验失败'])[0], errors: sres.errors, changes: sres.changes || [] };
    if (!sres.changes.length) return { ok: false, error: '没有产生可应用的变更', changes: [] };
    return { ok: true, tool: sres.tool, changes: sres.changes, source: 'local-rules', sourceLabel: '本地规则生成（离线可用）' };
  }

  window.__wrCustomTools = {
    version: VERSION,
    LIMITS: LIMITS,
    KINDS: KIND_ORDER.map(function (k) { return { key: k, label: KIND_META[k].label }; }),
    KIND_META: KIND_META,
    detectKind: detectKind,
    parseAmount: parseAmount,
    parseDeadline: parseDeadline,
    templateFields: templateFields,
    templateStats: templateStats,
    generateDraft: generateDraft,
    validateTool: validateTool,
    normalizeTool: normalizeTool,
    makeTool: makeTool,
    sampleEntries: sampleEntries,
    applyAction: applyAction,
    deriveStats: deriveStats,
    insightBullets: insightBullets,
    fieldById: fieldById,
    roleId: roleId,
    renderCoreShell: renderCoreShell,
    mount: mount,
    uid: uid,
    cleanValue: cleanValue,
    diffTool: diffTool,
    sanitizeAdjustment: sanitizeAdjustment,
    proposeModification: proposeModification,
    hasHistoryForField: hasHistoryForField
  };
})();
