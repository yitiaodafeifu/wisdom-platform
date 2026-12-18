/* ==========================================================================
   个人智慧平台 · 数据引擎、规划算法、本地小智大脑与 AES-GCM 加密备份
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'wisdom_platform_web_v1';

  function todayKey(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padLeft ? String(d.getMonth() + 1).padStart(2, '0') : ('0' + (d.getMonth() + 1)).slice(-2);
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDaysKey(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return todayKey(d);
  }

  function timeToMinutes(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return null;
    const [h, m] = hhmm.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }

  function minutesToTime(total) {
    const v = ((total % 1440) + 1440) % 1440;
    const h = String(Math.floor(v / 60)).padStart(2, '0');
    const m = String(v % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  /* ---------- 地理距离（Haversine，米） ---------- */
  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const rad = (v) => v * Math.PI / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ---------- 统一自由输入匹配器（所有模块共用） ----------
     用法：matchLibraryNote(用户输入, 数据库数组)，每条数据用 name + keys 提供名称/同义词。
     返回按关键词长度降序匹配到的条目，用户输入只要包含其中任意一个词就能命中。
     各模块的数据只负责「样本足够多、关键词够全」，匹配逻辑统一在这里。 */
  function matchLibraryNote(note, entries) {
    const t = String(note || '').trim().toLowerCase();
    if (!t || !Array.isArray(entries)) return [];
    const hits = [];
    entries.forEach(entry => {
      const keys = [entry.name, ...(entry.keys || [])].filter(Boolean);
      let best = 0;
      keys.forEach(k => {
        const kk = String(k).toLowerCase();
        if (kk.length >= 2 && t.includes(kk) && kk.length > best) best = kk.length;
      });
      if (best > 0) hits.push({ entry, len: best });
    });
    hits.sort((a, b) => b.len - a.len);
    return hits.map(h => h.entry);
  }

  /* ---------- 12 个内置模块注册表 ---------- */
  const MODULE_REGISTRY = [
    { id: 'weather', name: '天气', group: 'daily', color: '#5C93B8', span: 'span-6', icon: 'sun' },
    { id: 'meals', name: '吃饭', group: 'health', color: '#C09358', span: 'span-6', icon: 'meal' },
    { id: 'fitness', name: '健身', group: 'health', color: '#6B9B6E', span: 'span-6', icon: 'fitness' },
    { id: 'sports', name: '运动', group: 'health', color: '#E0653A', span: 'span-6', icon: 'sport' },
    { id: 'sleep', name: '睡眠', group: 'health', color: '#7E6FA8', span: 'span-6', icon: 'sleep' },
    { id: 'period', name: '生理期', group: 'health', color: '#B4657A', span: 'span-6', icon: 'heart' },
    { id: 'medicine', name: '吃药', group: 'health', color: '#B56B66', span: 'span-6', icon: 'pill' },
    { id: 'tasks', name: '事项', group: 'daily', color: '#4C8C7A', span: 'span-6', icon: 'check' },
    { id: 'memo', name: '备忘录', group: 'daily', color: '#C08A52', span: 'span-6', icon: 'note' },
    { id: 'work', name: '课表', group: 'daily', color: '#60798C', span: 'span-6', icon: 'school' },
    { id: 'wardrobe', name: '衣品穿搭', group: 'daily', color: '#C77BC4', span: 'span-6', icon: 'shirt' },
    { id: 'entertainment', name: '娱乐', group: 'daily', color: '#8A6BA8', span: 'span-6', icon: 'game' },
  ];

  /* ---------- 菜谱方案库 ---------- */
  const MEAL_PLANS = [
    {
      name: '家常均衡日',
      tag: '20 分钟快手 · 均衡营养',
      totalCalories: 1780,
      breakfast: { dish: '燕麦牛奶 + 水煮蛋 + 小番茄', kcal: 420 },
      lunch: { dish: '黑椒鸡胸杂粮饭 + 清炒西蓝花', kcal: 720 },
      dinner: { dish: '清蒸鲈鱼 + 蒜蓉油麦菜 + 半碗米饭', kcal: 640 },
    },
    {
      name: '轻负担减脂餐',
      tag: '高纤维饱腹 · 低油少盐',
      totalCalories: 1460,
      breakfast: { dish: '无糖豆浆 + 全麦吐司 + 煎蛋', kcal: 360 },
      lunch: { dish: '鲜虾荞麦冷面 + 凉拌黄瓜木耳', kcal: 580 },
      dinner: { dish: '番茄豆腐菌菇汤 + 鸡丝沙拉', kcal: 520 },
    },
    {
      name: '高蛋白训练日',
      tag: '配合力量训练 · 促肌肉恢复',
      totalCalories: 2120,
      breakfast: { dish: '全蛋2个 + 香蕉燕麦奶昔 + 坚果', kcal: 540 },
      lunch: { dish: '嫩煎牛排糙米碗 + 烤南瓜', kcal: 860 },
      dinner: { dish: '白灼基围虾 + 蒸红薯 + 时蔬', kcal: 720 },
    },
    {
      name: '暖胃舒缓日',
      tag: '温和好消化 · 适合降温或经期',
      totalCalories: 1680,
      breakfast: { dish: '红枣小米粥 + 蒸蛋羹', kcal: 400 },
      lunch: { dish: '山药排骨汤面 + 烫青菜', kcal: 690 },
      dinner: { dish: '南瓜蒸鸡腿 + 清炒菠菜', kcal: 590 },
    },
  ];

  /* ---------- 健身方案变式（4 套轮转） ---------- */
  const FITNESS_VARIANTS = [
    {
      name: '20 分钟全身激活',
      minutes: 20,
      calories: 155,
      intensity: '中等',
      exercises: [
        { name: '开合跳热身', prescription: '2 组 × 40 秒', cue: '前脚掌落地，呼吸均匀' },
        { name: '自重深蹲', prescription: '3 组 × 15 次', cue: '膝盖对准脚尖，臀部向后坐' },
        { name: '跪姿 / 标准俯卧撑', prescription: '3 组 × 12 次', cue: '核心收紧，不塌腰' },
        { name: '平板支撑', prescription: '3 组 × 40 秒', cue: '肩胛稳定，骨盆保持中立' },
      ],
    },
    {
      name: '25 分钟核心与肩背塑形',
      minutes: 25,
      calories: 185,
      intensity: '中偏高',
      exercises: [
        { name: '猫牛式脊柱唤醒', prescription: '2 组 × 10 次', cue: '配合呼气拱背，缓解久坐僵硬' },
        { name: '俯身 W-Y 字伸展', prescription: '3 组 × 15 次', cue: '沉肩夹背，别耸肩' },
        { name: '死虫式核心控制', prescription: '3 组 × 16 次', cue: '下背紧贴地面不悬空' },
        { name: '臀桥顶峰收缩', prescription: '3 组 × 15 次', cue: '最高点停顿 1 秒夹紧臀部' },
      ],
    },
    {
      name: '30 分钟燃脂循环',
      minutes: 30,
      calories: 260,
      intensity: '高',
      exercises: [
        { name: '高抬腿冲刺', prescription: '4 轮 × 30 秒', cue: '摆臂带动节奏' },
        { name: '交替弓箭步蹲', prescription: '4 轮 × 16 次', cue: '躯干保持直立' },
        { name: '登山跑', prescription: '4 轮 × 35 秒', cue: '收腹提膝，手腕在肩正下方' },
        { name: '臀桥 + 拉伸放松', prescription: '4 轮 × 40 秒', cue: '心率平稳后再坐下' },
      ],
    },
    {
      name: '12 分钟轻柔舒缓恢复',
      minutes: 12,
      calories: 65,
      intensity: '低',
      exercises: [
        { name: '颈肩慢绕环 + 胸椎打开', prescription: '2 组 × 45 秒', cue: '动作放慢，不屏气' },
        { name: '婴儿式深度拉伸', prescription: '2 组 × 60 秒', cue: '额头轻触垫面，肩背放松' },
        { name: '仰卧抱膝左右摇摆', prescription: '2 组 × 45 秒', cue: '轻柔按摩下背部' },
      ],
    },
  ];

  /* ---------- 睡眠睡前仪式（3 套） ---------- */
  const SLEEP_RITUALS = [
    { label: '第 1 / 6 套 · 经典降刺激', actions: ['远离屏幕蓝光', '温水泡脚 10 分钟', '4-7-8 腹式呼吸'] },
    { label: '第 2 / 6 套 · 脑力放空', actions: ['写下明日 3 件小事', '调暗卧室灯光', '听 10 分钟白噪音'] },
    { label: '第 3 / 6 套 · 身体松解', actions: ['热敷肩颈 8 分钟', '小腿拉伸', '卧床冥想扫描'] },
    { label: '第 4 / 6 套 · 舒缓助眠', actions: ['喝半杯温牛奶或温水', '简单拉伸 5 分钟', '关灯后做 10 次深呼吸'] },
    { label: '第 5 / 6 套 · 清爽入睡', actions: ['洗个温水澡', '房间通风 5 分钟', '手机放远一点充电'] },
    { label: '第 6 / 6 套 · 安静收尾', actions: ['翻几页纸质书', '整理一下桌面', '定好明早闹钟后不再看手机'] },
  ];

  /* ---------- 休闲娱乐推荐 ---------- */
  const LEISURE_PICKS = [
    { name: '散步听一段播客', minutes: 25, mood: '放空 · 户外微风', keys: ['播客', '散步', '走走', '户外', '透透气'] },
    { name: '看一集高分短纪录片', minutes: 35, mood: '充电 · 不刷碎片信息', keys: ['纪录片', '看片', '视频'] },
    { name: '泡杯热茶读 20 页纸质书', minutes: 30, mood: '安静 · 助眠', keys: ['读书', '看书', '阅读', '纸质书', '热茶'] },
    { name: '整理手机相册删 30 张废片', minutes: 15, mood: '清爽 · 轻成就感', keys: ['相册', '整理', '清理', '删照片'] },
    { name: '玩一会儿喜欢的游戏', minutes: 30, mood: '快乐 · 沉浸', keys: ['游戏', '打游戏', '开黑', '手游'] },
    { name: '听几首喜欢的歌', minutes: 15, mood: '放松 · 愉悦', keys: ['听歌', '音乐', '歌单', '听音乐'] },
    { name: '追一集喜欢的剧', minutes: 40, mood: '放松 · 沉浸', keys: ['追剧', '看剧', '电视剧', '综艺'] },
    { name: '画会儿画 / 做手工', minutes: 30, mood: '安静 · 专注', keys: ['画画', '手工', '涂鸦', '手账', '写字'] },
    { name: '和朋友聊聊天', minutes: 20, mood: '温暖 · 联结', keys: ['聊天', '朋友', '打电话', '视频通话'] },
    { name: '闭眼冥想 10 分钟', minutes: 10, mood: '安静 · 静心', keys: ['冥想', '呼吸练习', '打坐', '静心'] },
    { name: '躺下休息 / 小睡一会儿', minutes: 20, mood: '恢复 · 充电', keys: ['睡觉', '午睡', '小睡', '眯一会', '躺一会', '休息'] },
    { name: '收拾房间 / 做点家务', minutes: 20, mood: '清爽 · 轻成就感', keys: ['打扫', '房间', '家务', '收纳'] },
    { name: '出门随手拍几张照片', minutes: 20, mood: '发现 · 放松', keys: ['拍照', '摄影', '拍照片'] },
    { name: '看一部喜欢的电影', minutes: 90, mood: '沉浸 · 放松', keys: ['看电影', '电影', '影院'] },
    { name: '泡个热水澡 / 泡泡脚', minutes: 25, mood: '舒缓 · 助眠', keys: ['泡澡', '泡脚', '热水澡', '洗澡'] },
    { name: '撸撸猫 / 陪陪宠物', minutes: 15, mood: '治愈 · 放松', keys: ['撸猫', '撸狗', '宠物', '猫', '狗'] },
    { name: '做点烘焙 / 下厨', minutes: 45, mood: '专注 · 成就感', keys: ['烘焙', '做饭', '做菜', '蛋糕', '甜点'] },
    { name: '学点新东西（网课/教程）', minutes: 30, mood: '充电 · 成长', keys: ['网课', '学习', '教程', '技能'] },
    { name: '写写日记 / 复盘今天', minutes: 15, mood: '安静 · 整理思绪', keys: ['日记', '复盘', '记录今天'] },
    { name: '逛展 / 逛博物馆', minutes: 60, mood: '发现 · 充电', keys: ['展览', '博物馆', '美术馆', '逛展'] },
    { name: '露营 / 野餐', minutes: 120, mood: '户外 · 放空', keys: ['露营', '野餐'] },
    { name: '听段相声 / 看搞笑视频', minutes: 20, mood: '快乐 · 解压', keys: ['相声', '搞笑', '喜剧', '段子'] },
    { name: '玩会儿桌游 / 棋牌', minutes: 45, mood: '快乐 · 社交', keys: ['桌游', '棋牌', '麻将', '扑克', '象棋'] },
    { name: '看看漫画 / 动漫', minutes: 30, mood: '放松 · 沉浸', keys: ['漫画', '动漫', '番剧'] },
    { name: '去 KTV 唱几首歌', minutes: 90, mood: '解压 · 畅快', keys: ['KTV', '唱歌', '唱歌放松'] },
    { name: '玩一场剧本杀 / 密室逃脱', minutes: 120, mood: '刺激 · 社交', keys: ['剧本杀', '密室', '密室逃脱'] },
    { name: '去图书馆 / 书店坐坐', minutes: 60, mood: '沉浸 · 充电', keys: ['图书馆', '书店', '自习'] },
    { name: '逛公园 / 城市漫步', minutes: 45, mood: '放空 · 户外', keys: ['公园', '城市漫步', '漫步', '兜风'] },
    { name: '找家咖啡馆坐一会儿', minutes: 45, mood: '安静 · 放松', keys: ['咖啡馆', '咖啡店'] },
    { name: '约朋友吃顿饭', minutes: 90, mood: '温暖 · 社交', keys: ['聚餐', '约饭', '吃顿饭'] },
    { name: '看一场演出 / 音乐节', minutes: 120, mood: '释放 · 新鲜', keys: ['演出', '音乐节', 'livehouse', '演唱会'] },
    { name: '拼图 / 乐高 / 拼模型', minutes: 45, mood: '专注 · 成就感', keys: ['拼图', '乐高', '拼模型', '积木'] },
    { name: '练练字 / 书法', minutes: 20, mood: '安静 · 静心', keys: ['练字', '书法', '钢笔字'] },
    { name: '学一样乐器 / 练琴', minutes: 30, mood: '专注 · 成长', keys: ['乐器', '练琴', '吉他', '钢琴', '尤克里里'] },
    { name: '学点外语单词', minutes: 20, mood: '充电 · 成长', keys: ['外语', '英语', '背单词', '单词'] },
    { name: '写点代码 / 做个小作品', minutes: 45, mood: '专注 · 成就感', keys: ['编程', '写代码', '代码'] },
    { name: '听一期喜欢的播客', minutes: 30, mood: '充电 · 放空', keys: ['听播客', '听一期'] },
    { name: '做做园艺 / 侍弄花草', minutes: 30, mood: '治愈 · 安静', keys: ['养花', '园艺', '花草', '绿植'] },
    { name: '整理衣柜 / 断舍离', minutes: 30, mood: '清爽 · 轻成就感', keys: ['整理衣柜', '断舍离', '整理房间', '收拾'] },
    { name: '泡泡脚 / 做个拉伸', minutes: 20, mood: '舒缓 · 恢复', keys: ['泡脚', '拉伸放松', '松弛'] },
    { name: '洗个热水澡放松一下', minutes: 25, mood: '舒缓 · 放松', keys: ['热水澡', '洗澡放松', '淋浴'] },
    { name: '看看喜欢的综艺 / 脱口秀', minutes: 40, mood: '快乐 · 解压', keys: ['脱口秀', '搞笑综艺', '下饭视频'] },
    { name: '给家人打个电话', minutes: 15, mood: '温暖 · 联结', keys: ['给家人打电话', '家人', '爸妈'] },
    { name: '做一次简单的身体拉伸', minutes: 15, mood: '恢复 · 放松', keys: ['身体拉伸', '伸展', '拉筋'] },
    { name: '翻翻相册 / 回忆整理', minutes: 15, mood: '温暖 · 整理', keys: ['翻相册', '回忆', '整理照片'] },
    { name: '养养鱼 / 看看小动物视频', minutes: 15, mood: '治愈 · 放松', keys: ['猫猫视频', '小狗视频', '治愈视频', '萌宠'] },
    { name: '写写愿望清单 / 计划', minutes: 20, mood: '清晰 · 充电', keys: ['愿望清单', '计划', '目标清单', '手账本'] },
    { name: '做点轻运动 (散步瑜伽)', minutes: 25, mood: '舒展 · 放松', keys: ['轻运动', '散步瑜伽', '活动一下'] },
    { name: '听歌发呆什么也不干', minutes: 15, mood: '放空 · 休息', keys: ['发呆', '什么都不干', '放空'] },
    { name: '逛逛菜市场 / 超市', minutes: 45, mood: '烟火气 · 放松', keys: ['菜市场', '超市', '逛逛'] },
  ];

  /* ---------- 小智本地常识库（移植自 life_kb.dart） ---------- */
  const EMERGENCY_SIGNALS = [
    '胸痛', '胸口疼', '心口疼', '呼吸困难', '喘不上气', '喘不过气',
    '意识模糊', '昏过去', '晕倒', '昏迷', '抽搐', '大出血', '血止不住', '止不住血',
    '剧烈头痛', '头痛欲裂', '吐血', '便血', '黑便', '半边麻', '说话不清',
    '嘴歪', '脸歪', '半边身子', '过敏喘', '喉咙肿', '自杀', '想死', '不想活'
  ];

  const LIFE_TOPICS = [
    { id: 'insomnia', title: '睡不着 / 躺下脑子停不下来', keywords: ['睡不着', '失眠', '躺下就清醒', '入睡困难', '翻来覆去', '睡不踏实'],
      answer: '躺下 20 分钟还清醒，就别继续躺了——越躺越焦虑，大脑会把床和「清醒」绑在一起。\n起来到客厅，开一盏暗灯，做点无聊的事（看纸质书、叠衣服），有困意再回床。\n今晚别补觉、别提前上床，明天照常时间起，靠第二天的困意把节律拉回来。\n咖啡因半衰期约 5 小时，下午两点后别再喝咖啡和浓茶。' },
    { id: 'stay_up_recovery', title: '熬夜之后怎么恢复', keywords: ['熬夜', '通宵', '没睡够', '睡太晚', '补觉', '睡得少'],
      answer: '第二天别睡到中午，最多比平时晚起 1 小时，否则今晚又睡不着，节律越拖越乱。\n中午补 20 分钟（别超过 30 分钟，超过会进入深睡眠，醒来更昏）。\n当天多喝水、正常吃饭，别靠甜食和能量饮料硬顶——血糖过山车会让你更困。\n晚上提前 1 小时关灯上床，一次熬夜大约需要 2～3 天才能补回来。' },
    { id: 'early_wake', title: '凌晨醒来就睡不着', keywords: ['早醒', '凌晨醒', '三四点醒', '醒了睡不着', '半夜醒'],
      answer: '醒了别看时间，也别看手机——看到「才 4 点」会让焦虑直接上来。\n躺着做慢呼吸：吸气 4 秒、屏 2 秒、呼气 6 秒，重复十几轮。呼气比吸气长，能压低心率。\n如果一周有 3 天以上这样、持续一个月，且白天明显撑不住，去睡眠门诊看看，别自己扛。' },
    { id: 'nap', title: '午睡睡多久', keywords: ['午睡', '午觉', '中午睡', '小睡'],
      answer: '20 分钟最划算：只进浅睡，醒来清爽，也不影响晚上。\n超过 30 分钟容易进深睡，被叫醒会有一阵子头昏（睡眠惯性）。\n下午 3 点后别睡，会把晚上的困意提前用掉。' },
    { id: 'breakfast', title: '早饭吃什么', keywords: ['早饭', '早餐', '早上吃什么', '不吃早饭'],
      answer: '一个简单公式：一份蛋白质 + 一份主食 + 一点果蔬。\n比如鸡蛋两个 + 全麦面包两片 + 一杯牛奶 + 一个苹果。\n只吃粥和馒头（纯碳水）上午容易困，因为血糖上得快下得也快。\n来不及就用牛奶加坚果顶一下，比空着肚子强。' },
    { id: 'takeout', title: '外卖怎么点健康一点', keywords: ['外卖', '点餐', '在外面吃', '快餐', '食堂'],
      answer: '优先选能看出原形的菜（清炒、蒸、炖），少选裹糊油炸和重芡汁的。\n点一份带绿叶菜的，再加一个蛋白质（鸡蛋、豆腐、瘦肉、鱼）。\n主食可以要半份；汤别喝到底，盐大多沉在汤里。\n麻辣烫、香锅这类可以自己选菜的最好用——多选菜、少选丸子和宽粉。' },
    { id: 'too_salty', title: '菜做咸了怎么办', keywords: ['太咸', '咸了', '盐放多'],
      answer: '加料不加盐：放一点糖或几滴醋能压咸味，加半勺淀粉水让汤汁变稠也能减轻。\n汤咸了就扔一块生土豆或几片豆腐进去煮 10 分钟，捞出来别吃。\n下一顿时少吃点咸菜、酱料，把当天总量找补回来。' },
    { id: 'leftovers', title: '隔夜菜能不能吃', keywords: ['隔夜菜', '剩菜', '昨天剩', '剩饭'],
      answer: '能，但要满足三条：出锅后 2 小时内进冰箱、冷藏不超过 24 小时、吃之前彻底加热到滚。\n绿叶菜、凉拌菜、海鲜、溏心蛋这几类最好当顿吃完，不留。\n米饭要注意：室温放久的米饭风险比肉菜高（蜡样芽孢杆菌），剩饭要么冷藏要么别留。\n闻着、看着、尝着有一样不对，直接倒掉，别舍不得。' },
    { id: 'water', title: '一天该喝多少水', keywords: ['喝水', '喝多少水', '一天几杯', '缺水'],
      answer: '看尿色比数杯数靠谱：淡黄色刚好，深黄说明少了，透明无色说明喝多了。\n一般成年人一天 1500～1700 毫升（含汤和饮料），出汗多、天热要加。\n别一次灌一大瓶，分次喝，每次 200 毫升左右。\n运动后补水要带点盐分，光喝白水太多反而会稀释血钠。' },
    { id: 'coffee', title: '咖啡能喝多少', keywords: ['咖啡', '咖啡因', '美式', '拿铁'],
      answer: '健康成年人一天咖啡因控制在 400 毫克内，大约是 2～3 杯美式。\n下午 2 点后别再喝，咖啡因在体内要 5 小时才代谢一半。\n空腹喝容易胃不舒服，先吃点东西。\n心慌、手抖、睡不着就是超量了，不是「不够提神」，别再续。' },
    { id: 'alcohol', title: '喝酒要注意什么', keywords: ['喝酒', '喝醉', '解酒', '酒精', '应酬'], seeDoctor: true,
      answer: '先说实话：没有真正能「解酒」的东西，只有让身体慢慢代谢。\n喝前吃点东西垫底，别空腹；喝的过程多喝白水，一小时一杯水。\n不要用浓茶或咖啡「醒酒」，只会让你更脱水、更心慌。\n吐的时候一定侧躺，防止误吸——这是醉酒最危险的地方。\n吃药期间（尤其头孢类、甲硝唑）绝对不喝酒。' },
    { id: 'cold', title: '感冒了怎么办', keywords: ['感冒', '着凉', '流鼻涕', '打喷嚏', '鼻塞'], seeDoctor: true,
      answer: '普通感冒是病毒，抗生素没用，一般 7～10 天自己好。\n能做的：多睡、多喝温水、鼻子堵了用生理盐水洗鼻，屋里别太干。\n头疼、嗓子疼得难受可以按说明书吃退烧止痛药，别叠加吃两种同类药。\n感冒药别混着吃——很多复方感冒药里已经含退烧成分，叠加会过量。' },
    { id: 'fever', title: '发烧要不要捂汗', keywords: ['发烧', '发热', '烧到', '退烧', '体温高'], seeDoctor: true,
      answer: '不要捂汗。捂被子会让热量散不出去，体温可能更高，小孩尤其危险。\n正确做法：穿薄一点、盖薄一点，让身体自然散热；多喝水补流失的水分。\n觉得难受可以按说明书用退烧药，重点看「人舒不舒服」，不是死盯数字。\n温水擦身可以，别用酒精擦，也别用冰水。' },
    { id: 'sore_throat', title: '嗓子疼', keywords: ['嗓子疼', '喉咙痛', '咽痛', '喉咙干'], seeDoctor: true,
      answer: '温盐水漱口（一杯温水小半勺盐）一天几次，消肿效果比含片实在。\n多喝温水，别喝烫的、别喝冰的浓甜饮料。\n说话小声点，别硬喊。\n如果疼到咽口水都困难、张嘴看到扁桃体上有白点、或伴随高烧，去看医生。' },
    { id: 'cough', title: '咳嗽老不好', keywords: ['咳嗽', '干咳', '有痰', '咳痰'], seeDoctor: true,
      answer: '先分清：干咳多是气道受刺激，有痰说明在排东西，别硬压着不咳。\n屋里加湿、多喝温水，睡前别吃太甜太咸的东西。\n有痰的咳嗽不建议自己用强力镇咳药，把痰憋在里面更麻烦。\n咳超过 3 周、痰里带血、或一躺下就咳得厉害，去查一下。' },
    { id: 'diarrhea', title: '拉肚子 / 吃坏肚子', keywords: ['拉肚子', '腹泻', '拉稀', '吃坏', '跑肚'], seeDoctor: true,
      answer: '最要紧的不是止泻，是别脱水。少量多次喝淡盐水或口服补液盐。\n吃的清淡点：白粥、面条、馒头、香蕉；暂时别碰牛奶、油腻和生冷。\n先别自己吃止泻药——如果是细菌感染，止泻会把细菌留在肠道里。\n出现血便、持续高烧、尿明显变少（脱水），立刻去医院。' },
    { id: 'constipation', title: '便秘', keywords: ['便秘', '拉不出', '大便干', '排便困难'],
      answer: '先加两样：水和膳食纤维（蔬菜、燕麦、火龙果、西梅）。纤维没有水反而更堵。\n固定一个时间蹲厕所（早饭后最容易有便意），别带手机，蹲 5 分钟就起来。\n每天走 20 分钟，肠道蠕动靠身体动起来。\n别长期靠泻药，会让肠道越来越懒；超过两周没改善去看消化科。' },
    { id: 'stomach_ache', title: '胃疼 / 反酸烧心', keywords: ['胃疼', '胃痛', '反酸', '烧心', '胃不舒服', '胃胀'], seeDoctor: true,
      answer: '反酸烧心的，先改三件事：别吃太饱（七分）、吃完 2 小时内别躺下、睡时枕头垫高一点。\n少吃刺激的：浓茶、咖啡、酒、辣椒、甜食、碳酸饮料。\n别自己长期吃抑酸药掩盖症状。\n如果疼是空腹痛或夜间痛、黑便、体重莫名下降，尽快去查，别拖。' },
    { id: 'dysmenorrhea', title: '痛经怎么办', keywords: ['痛经', '来事疼', '月经痛', '大姨妈疼', '经期腹痛'], seeDoctor: true,
      answer: '热敷最直接：热水袋敷小腹，效果和止痛药接近，且没有副作用。\n疼得难受可以按说明书用止痛药（布洛芬一类），在疼刚开始时就吃，比忍到剧痛再吃管用。\n这几天别喝冰的、别熬夜，适当走动比一直躺着更缓解。\n如果疼到起不来床、吃止痛药也不管用、或一年比一年重，去妇科查一下（可能是子宫内膜异位症）。' },
    { id: 'period_myths', title: '经期能不能洗头 / 运动', keywords: ['经期洗头', '月经洗头', '经期运动', '来事能运动吗', '经期洗澡'],
      answer: '能洗头，也能洗澡——用温水、洗完吹干就行。「经期不能洗头」是没根据的说法。\n能运动，散步、拉伸、瑜伽都可以，适度活动反而能缓解痛经。\n量大的那一两天别做倒立、剧烈跳跃和负重训练，其余照常。\n只有一条真禁忌：别盆浴、别游泳（感染风险），淋浴没问题。' },
    { id: 'doms', title: '运动后肌肉酸痛', keywords: ['肌肉酸痛', '酸痛', '练完疼', '延迟性酸痛', '腿酸'],
      answer: '这种酸痛（练后 1～2 天最明显）是正常的，说明肌肉受了新刺激，不是受伤。\n轻度活动比躺着好：散步、慢骑、拉伸，能加快恢复。\n睡够、吃够蛋白质，恢复主要发生在睡觉时。\n如果是关节里疼、某个点一按就剧痛、或尿色变深（酱油色），停下并就医。' },
    { id: 'pre_workout', title: '运动前吃什么', keywords: ['运动前吃', '练前吃', '健身前', '跑步前'],
      answer: '练前 1～2 小时吃点好消化的碳水 + 少量蛋白质：香蕉 + 酸奶、面包 + 鸡蛋。\n别空着肚子做力量训练，也别刚吃完大餐就去练。\n练前别大量喝咖啡（心跳快、容易慌），也别喝酒。\n练超过 1 小时，中途补点水；出汗多就补含电解质的。' },
    { id: 'sedentary', title: '久坐腰酸 / 肩颈僵', keywords: ['久坐', '腰酸', '肩颈', '脖子僵', '颈椎', '腰疼'],
      answer: '每 45 分钟起来 2 分钟，走动或靠墙站，比任何按摩都管用。\n屏幕顶到眼睛高度，别低头；椅子坐满，腰后垫个小枕。\n两个动作每天做：下巴微收（挤双下巴）10 次 × 3 组；靠墙站，后脑勺和肩胛贴墙 3 分钟。\n如果疼往手臂串、手指发麻，别只当劳损，去查颈椎。' },
    { id: 'knee_pain', title: '跑步膝盖疼', keywords: ['跑步膝盖', '膝盖疼', '跑步膝', '膝盖痛'], seeDoctor: true,
      answer: '先停跑，别硬撑——疼着跑会把一周的问题拖成三个月。\n换成不冲击的运动：游泳、骑车、椭圆机，保持心肺不掉。\n练臀中肌和大腿前侧（侧抬腿、靠墙静蹲），膝盖疼很多是臀部不稳导致。\n恢复跑步要循序渐进，每周里程增加不超过 10%。' },
    { id: 'sunscreen', title: '防晒怎么做', keywords: ['防晒', '防晒霜', '晒黑', '紫外线', 'spf'],
      answer: '量比牌子重要：全脸要挤到两指长（约 1 元硬币大小），绝大多数人只涂了 1/3。\n出门前 15 分钟涂，户外每 2 小时补一次，出汗或游泳后立刻补。\n阴天也要防，紫外线穿透云层；上午 10 点到下午 4 点最强，帽子加遮挡比单靠霜靠谱。\n防晒是防老和防皮肤癌，不只是防晒黑。' },
    { id: 'eye_strain', title: '看屏幕久了眼睛酸', keywords: ['眼睛酸', '眼睛干', '眼疲劳', '看屏幕', '眼睛疼', '视力模糊'],
      answer: '20-20-20：每 20 分钟，看 20 英尺（约 6 米）外的东西 20 秒。\n有意识地多眨眼——盯屏幕时眨眼次数会掉到正常的 1/3，干就是这么来的。\n屏幕亮度调到和环境差不多，别在全黑屋里看亮屏。\n人工泪液可以缓解干涩，但别用带「去红血丝」成分的，那是治标伤本。' },
    { id: 'mouth_ulcer', title: '口腔溃疡', keywords: ['口腔溃疡', '嘴破', '溃疡', '嘴里起泡'], seeDoctor: true,
      answer: '一般 1～2 周自己好。这期间别吃辣、酸、烫、硬的，别去舔。\n淡盐水漱口保持清洁；疼得影响吃饭可以用溃疡贴或局部麻醉凝胶（按说明）。\n补点维生素 B 和 C 有帮助但不是特效。\n超过两周不愈、同一个位置反复烂、摸起来发硬，一定要去口腔科看。' },
    { id: 'mosquito', title: '蚊子咬 / 痒', keywords: ['蚊子', '蚊虫', '被咬', '痒', '包'],
      answer: '别挠——挠会释放更多组胺，越挠越痒，还容易感染留疤。\n冷敷最有效：冰袋或冷水冲 1 分钟，痒感立刻降下来。\n炉甘石洗剂安全好用；痒得厉害可以按说明用抗组胺药膏。\n如果出现发烧、大片红肿扩散、关节痛（尤其从野外回来），要就医排查。' },
    { id: 'stiff_neck', title: '落枕', keywords: ['落枕', '脖子动不了', '脖子疼转不了'],
      answer: '前 24 小时冷敷，之后热敷，每次 15 分钟。\n别硬掰脖子，也别让人猛按——落枕是肌肉痉挛，越暴力越紧。\n做小幅度的缓慢转头，在不太疼的范围内活动，比完全不动恢复快。\n一般 3～5 天缓解；如果手臂发麻或疼得完全不能动，去骨科。' },
    { id: 'cut_wound', title: '手被割破 / 小伤口', keywords: ['割破', '划伤', '伤口', '流血', '擦伤', '破了'], seeDoctor: true,
      answer: '先用流动清水冲 5 分钟（别用酒精直接冲伤口，疼且伤组织），再按压止血。\n止血后用碘伏消毒周围皮肤，贴创可贴；每天换一次，湿了脏了立刻换。\n生锈金属、动物咬伤、伤口深或脏，要去医院评估破伤风/狂犬疫苗。\n之后如果红肿热痛加重、有脓、发烧，说明感染了，去处理。' },
    { id: 'burn', title: '轻微烫伤', keywords: ['烫伤', '烫到', '烧伤', '被油溅'], seeDoctor: true,
      answer: '立刻用流动冷水冲 15～20 分钟，这是唯一真正有效的一步，别省时间。\n千万别涂牙膏、酱油、香油、紫药水——会让医生看不清创面，还容易感染。\n冲完用干净纱布松松盖住，起水泡别挑破。\n面积大于手掌、在脸/手/关节/会阴、或皮肤发白发黑没痛感，直接去医院。' },
    { id: 'phone_water', title: '手机进水', keywords: ['手机进水', '掉水里', '进水', '泡水'],
      answer: '立刻关机，别充电——通电是进水后烧主板的主要原因。\n擦干外表，把手机口朝下轻甩几下，取出 SIM 卡托。\n别用吹风机热风吹、也别放米缸，这两种土办法都会让情况更糟（热气把水推向更深处、米灰进接口）。\n放在通风干燥处 24～48 小时，再开机试。真要救数据尽早送修。' },
    { id: 'black_circle', title: '黑眼圈', keywords: ['黑眼圈', '眼袋', '眼睛肿'],
      answer: '先分辨：拉平皮肤颜色变淡是血管型（熬夜、循环差），不变是色素型（晒、揉眼）。\n血管型的解法只有一条真的有用——睡够。冷敷能临时救急。\n色素型靠防晒 + 别揉眼，美白成分要长期用才有变化。\n眼霜能改善的不多，别为这个花大钱。' },
    { id: 'static', title: '衣服静电 / 有味道', keywords: ['静电', '衣服有味', '衣服臭', '霉味', '除味'],
      answer: '静电：洗的时候加一点柔顺剂，或穿之前在衣服内侧抹一点护手霜；屋里太干加湿最有效。\n阴干衣服的霉味：洗的时候加半杯白醋，洗完立刻取出别闷在洗衣机里。\n火锅味：挂在通风处一晚，或喷点柠檬水再晾，比喷香水靠谱。' },
    { id: 'stress', title: '压力大 / 焦虑', keywords: ['压力', '焦虑', '紧张', '心慌', '烦躁', '静不下来'], seeDoctor: true,
      answer: '先让身体降下来，再谈道理：慢呼吸（吸 4 秒、呼 6 秒）做 2 分钟，心率会跟着降。\n把脑子里转的事写下来，分成「今天能做的」和「做不了的」——焦虑多半来自混在一起。\n每天动 20 分钟，效果不比药差，这是有数据支持的。\n如果持续两周以上影响吃饭睡觉工作，去心理科看看，这跟感冒去看医生一样正常。' },
    { id: 'low_mood', title: '心情低落', keywords: ['心情不好', '低落', '难过', '没劲', '提不起劲', '抑郁'], seeDoctor: true,
      answer: '低落本身是正常反应，不用急着「振作起来」，先允许它存在。\n做一件最小的事：出门走 10 分钟、洗个热水澡、给一个人发条消息。行动先于情绪。\n别用酒、暴食、刷手机硬压，这些过后会更空。\n如果两周以上几乎每天都这样、对什么都提不起兴趣，去心理科或精神科聊聊，别自己扛。' },
    /* ---- 日常健康与护理 ---- */
    { id: 'handwash', title: '洗手', keywords: ['洗手', '手卫生'],
      answer: '用流动水 + 肥皂/洗手液，搓够 20 秒（大概唱两遍生日歌）。\n重点搓手心、手背、指缝、指尖和手腕，最后冲干净擦干。\n饭前便后、外出回家、摸过快递/生肉后都要洗。' },
    { id: 'shower', title: '洗澡', keywords: ['洗澡', '洗澡水温', '多久洗一次澡'],
      answer: '水温 37~40℃ 左右最舒服，别太烫，时间 10~15 分钟即可。\n一般每天或隔天洗一次，出汗多就及时冲一下。\n空腹、酒后、刚吃饱别立刻洗；洗完及时擦干头发，别着凉。' },
    { id: 'toothcare', title: '刷牙与口腔护理', keywords: ['刷牙', '牙龈出血', '口腔护理', '牙线'], seeDoctor: true,
      answer: '每天早晚各刷一次，每次约 2 分钟，用巴氏刷牙法（牙刷 45° 对着牙龈小幅震动）。\n刷牙后用牙线或冲牙器清理牙缝，比单刷牙更重要。\n牙龈经常出血、口臭持续或牙疼，先去看牙医，别只换牙膏。' },
    { id: 'hair_loss', title: '掉头发', keywords: ['掉头发', '脱发', '洗头掉发'],
      answer: '每天掉 50~100 根属于正常代谢，洗头时掉一把不用慌。\n睡够、吃够蛋白质，少熬夜；洗头用指腹按摩，别用指甲抓。\n如果局部斑秃、发际线明显后移或持续大量掉发，去皮肤科查一下。' },
    { id: 'dandruff', title: '头皮屑 / 头皮痒', keywords: ['头皮屑', '头屑', '头皮痒'],
      answer: '头皮屑多和真菌、出油或干燥有关：2~3 天洗一次头，水温别太高。\n可以换用含酮康唑/二硫化硒的洗发水，按说明用一两周看效果。\n别用指甲猛抓，少熬夜少吃油腻甜食；红肿流黄水要去看皮肤科。' },
    { id: 'cold_hands', title: '手脚冰凉 / 怕冷', keywords: ['手脚冰凉', '怕冷', '体寒'],
      answer: '多和循环差、贫血或穿得不够有关：先把脖子、腰腹、脚踝保暖做好。\n每天快走或慢跑 20 分钟，睡前热水泡脚 10 分钟，比单吃补品管用。\n如果伴随乏力、头晕、月经量多，查一下血常规看有没有贫血。' },
    { id: 'nosebleed', title: '流鼻血', keywords: ['流鼻血', '鼻出血'], seeDoctor: true,
      answer: '坐直身体微微前倾，用手指捏住鼻翼（鼻软骨处）持续按压 10 分钟，用嘴呼吸。\n千万别仰头，也别往鼻孔里塞纸巾，容易呛咳或撕裂伤处。\n可按压冰敷鼻梁。经常流鼻血、按压 20 分钟止不住或出血量大，立即就医。' },
    { id: 'sprain', title: '崴脚 / 扭伤', keywords: ['崴脚', '扭伤', '脚扭了', '拉伤'], seeDoctor: true,
      answer: '前 48 小时遵循 RICE：休息、冰敷（每次 15~20 分钟，隔毛巾）、加压包扎、抬高患肢。\n先别热敷、别揉搓、别涂活血药酒，会加重肿胀。\n完全不能踩地、肿得很厉害或听到响声，尽快去医院拍片排除骨折。' },
    { id: 'heatstroke', title: '中暑', keywords: ['中暑', '热到了', '头晕恶心 热'], seeDoctor: true,
      answer: '立刻转移到阴凉通风处，解开衣领、扇风降温，小口多次喝淡盐水或运动饮料。\n用湿毛巾敷额头、脖子、腋下。\n出现高热、意识模糊、不出汗、抽搐，立刻拨打 120 并继续降温。' },
    { id: 'carsick', title: '晕车', keywords: ['晕车', '晕船', '晕机'],
      answer: '坐前排或靠窗位置，看远处地平线，别看手机和书。\n出发前别吃太饱也别空肚子，保持车内通风，可闻一点柑橘皮。\n容易晕的人提前半小时按说明用晕车药，或者闭眼靠在椅背上休息。' },
    { id: 'hiccup', title: '打嗝', keywords: ['打嗝', '嗝停不下来'],
      answer: '慢慢喝几口温水，或深吸一口气尽量憋住 10 秒再缓缓呼出。\n也可以屏气后分几次小口咽水，大多数几分钟内自行停止。\n如果连续打嗝超过 2 天，或伴胸痛、呕吐，去医院看看。' },
    { id: 'bloating', title: '胀气', keywords: ['胀气', '肚子胀', '胃胀气'],
      answer: '吃饭慢一点、别边吃边说话，少喝碳酸饮料和嚼口香糖。\n饭后散步 10 分钟比躺着好；少吃豆类、红薯、洋葱等易产气食物观察一下。\n顺时针轻揉腹部有助排气。反复胀气伴腹痛、体重下降要就医。' },
    { id: 'allergy', title: '过敏 / 花粉季', keywords: ['过敏', '花粉', '打喷嚏 痒', '皮肤痒'],
      answer: '花粉季出门戴口罩、回家洗把脸冲下鼻子，关窗用空气净化器。\n皮肤痒别抓，冷敷或按说明涂抗过敏药膏；勤换床单减少尘螨。\n如果出现嘴唇肿、呼吸困难、全身大片风团，立即就医/拨 120。' },
    { id: 'acne', title: '长痘痘', keywords: ['痘痘', '长痘', '青春痘', '闭口'],
      answer: '用温和洁面产品早晚各一次就够，别过度清洁也别用手挤。\n少糖少奶（尤其奶茶）少熬夜，枕套勤换。\n红肿疼痛较重要看皮肤科，医生开的药膏比自己乱用祛痘产品靠谱。' },
    { id: 'sunburn', title: '晒伤', keywords: ['晒伤', '晒红', '脱皮'],
      answer: '发红发烫时先用冷毛巾或凉水冲淋降温，每次 10~15 分钟，多补水。\n涂纯芦荟胶或保湿霜，起水泡别挑破，之后会自然脱皮别撕。\n大片水泡、发烧头晕要就医。下次出门记得物理遮挡 + 补涂防晒。' },
    /* ---- 运动健康 ---- */
    { id: 'warmup', title: '运动前热身', keywords: ['热身', '运动前热身', '运动前准备'],
      answer: '热身 5~10 分钟：先原地快走/慢跑让身体热起来，再做关节绕环和动态拉伸。\n高强度运动前别做长时间静态拉伸，反而可能影响发挥。\n冷天多热身 5 分钟，用能微微出汗、心跳加快为标准。' },
    { id: 'post_stretch', title: '运动后拉伸', keywords: ['运动后拉伸', '拉伸多久', '放松肌肉'],
      answer: '运动后花 5~10 分钟静态拉伸，每个部位保持 20~30 秒，配合深呼吸。\n拉到有轻微牵拉感就行，别弹震、别拉到疼。\n重点拉当天练到的部位，再喝点水，恢复会更好。' },
    { id: 'running_form', title: '跑步呼吸与姿势', keywords: ['跑步呼吸', '跑步姿势', '跑步怎么呼吸'],
      answer: '呼吸自然：鼻吸口呼或口鼻并用，节奏可以试试「两步一吸两步一呼」。\n上身稍前倾、肩膀放松、摆臂在身体两侧前后摆；脚落在身体正下方，步幅别太大。\n配速以能完整说一句话为准，新手先「能跑完」再追求快。' },
    { id: 'daily_steps', title: '每天走多少步', keywords: ['步数', '每天走多少步', '一万步'],
      answer: '健康成年人每天 6000~8000 步就有明显好处，不必迷信一万步。\n比起偶尔冲量，每天稳定走、少坐更重要。\n想减脂可以配合饮食，并在走路中加入几分钟快走。' },
    { id: 'muscle_cramp', title: '抽筋', keywords: ['抽筋', '腿抽筋', '游泳抽筋'],
      answer: '腿抽筋时慢慢把脚尖向身体方向勾，轻柔拉伸小腿，配合热敷按摩。\n常见原因：疲劳、受凉、缺水或电解质不足。运动前后补水补盐，睡前拉伸一下。\n游泳时抽筋立刻改为仰浮、拉脚趾并呼救，别慌。频繁抽筋要查原因。' },
    /* ---- 情绪 / 学习 / 工作 ---- */
    { id: 'procrastination', title: '拖延', keywords: ['拖延', '不想开始', '拖延症', '不想做'],
      answer: '用「两分钟法则」：只做两分钟开头的事，比如打开文档写一行字。\n把任务拆到很小、很具体，比如不是「写报告」而是「列 3 个小标题」。\n手机放到看不见的地方，先做 10 分钟，往往就停不下来了。' },
    { id: 'focus', title: '专注不下来 / 总分心', keywords: ['分心', '专注不下来', '走神', '注意力不集中'],
      answer: '一次只做一件事，用番茄钟：专注 25 分钟，休息 5 分钟。\n把手机静音或放到另一个房间，关掉消息弹窗。\n脑子里冒出杂念就先写在旁边纸上，告诉它「等会再说」，然后回到当下任务。' },
    { id: 'study_memory', title: '背书 / 记不住', keywords: ['背书', '记不住', '记忆', '复习'],
      answer: '别反复干读：读完一小段合上书试着复述，卡住再看，这叫主动回忆，记得最牢。\n用间隔重复：今天学完，隔 1 天、3 天、7 天各复习一次。\n睡前过一遍、早上回想一遍，睡眠会帮你巩固记忆。' },
    { id: 'posture', title: '坐姿 / 电脑前', keywords: ['坐姿', '驼背', '办公椅', '电脑前'],
      answer: '屏幕上沿与眼睛平齐，椅子坐满，腰背有支撑，双脚平放地面。\n每 45 分钟起来走动 2 分钟，做几次扩胸和收下巴。\n别在床上长时间用笔记本，弯腰低头最伤颈腰。' },
    { id: 'phone_before_sleep', title: '睡前玩手机', keywords: ['睡前玩手机', '熬夜看手机', '手机蓝光'],
      answer: '睡前 30~60 分钟尽量放下手机，改成看书、拉伸、听轻音乐。\n如果一定要用，开夜间模式、调低亮度，手机拿远一点别怼脸。\n蓝光会推迟褪黑素分泌，让你更晚才有困意——睡不着就先别刷手机。' },
    { id: 'refuse_others', title: '不好意思拒绝别人', keywords: ['拒绝', '不好意思拒绝', '不想答应', '怎么说不'],
      answer: '可以先感谢再给出简短理由，比如「谢谢你想到我，但我最近排得满，这次帮不上」。\n不用过度解释、不用编大理由，温和而直接就够了。\n帮不了不代表你不好；先照顾好自己，才能持续地对别人好。' },
    { id: 'apology', title: '道歉 / 吵架之后', keywords: ['道歉', '说对不起', '吵架', '闹矛盾'],
      answer: '先等双方情绪降下来再谈，别在气头上翻旧账。\n道歉时说清楚「我哪里做得不对 + 造成了什么影响 + 下次怎么做」，别加「但是」。\n对事不对人，重点放在解决问题和以后的约定上。' },
    { id: 'social_tired', title: '社交疲惫', keywords: ['社交疲惫', '不想说话', '社交累', 'i人'],
      answer: '社交后累很正常，给自己留独处充电的时间，不必勉强赴每一个约。\n提前给自己设一个离开时间，累了就礼貌提前走。\n真正重要的关系不需要时刻在线，少而深比多而浅更省力。' },
    { id: 'saving_money', title: '存钱 / 月光', keywords: ['存钱', '攒钱', '月光', '省钱'],
      answer: '先记账一周，看清钱都花到哪里去了比盲目省更重要。\n试试「50/30/20」：50% 必要开支、30% 想要、20% 存起来，发薪日先存再花。\n把存钱账户和日常消费账户分开，减少随手就能花掉的诱惑。' },
    { id: 'impulse_buy', title: '冲动消费', keywords: ['冲动消费', '剁手', '想买', '买买买'],
      answer: '想买的东西先放购物车 24 小时，明天还纠结再考虑。\n问自己：没有它生活会受什么影响？家里有没有类似的？\n给自己设每月「想买就买」额度，花完就等下个月，既快乐又不后悔。' },
    /* ---- 居家 / 生活技巧 ---- */
    { id: 'fridge_storage', title: '冰箱保存食物', keywords: ['冰箱', '冷藏', '食物保存', '保鲜'],
      answer: '熟食和剩菜趁温热密封放冷藏，24 小时内吃完，吃前彻底加热。\n生肉海鲜单独放最底层，避免汁水滴到熟食。\n冰箱塞七分满、冷气流通才保鲜；绿叶菜别贴冷冻壁冻伤。' },
    { id: 'food_poisoning', title: '上吐下泻 / 吃坏东西', keywords: ['食物中毒', '上吐下泻', '吃坏肚子 吐'], seeDoctor: true,
      answer: '先防脱水：少量多次喝口服补液盐或淡盐水，别一次猛灌。\n先别乱吃止吐止泻药，吐泻是身体在排东西。\n严重呕吐无法进水、便血、高烧、意识模糊、尿量明显减少，立刻就医。' },
    { id: 'spicy', title: '太辣了怎么办', keywords: ['吃辣', '太辣', '辣到了'],
      answer: '喝牛奶、酸奶或吃点豆奶、冰淇淋最解辣，脂肪能把辣椒素带走。\n别猛喝水或冰啤酒，只会把辣味摊开；吃几口米饭、馒头也行。\n胃不好的人别空腹吃辣，之后喝点温水或稀粥缓一缓。' },
    { id: 'fruit_wash', title: '洗水果', keywords: ['洗水果', '水果怎么洗', '农残'],
      answer: '用流动清水冲洗 + 用手轻轻搓表面 30 秒以上，别只泡着不动。\n葡萄、圣女果、草莓可在流水下逐个冲，先别把蒂摘掉避免水进果肉。\n削皮是去掉表面残留最有效的方式，最后入口前再冲一次就好。' },
    { id: 'microwave', title: '微波炉加热', keywords: ['微波炉', '加热食物', '微波加热'],
      answer: '用微波炉专用碗，盖子留透气孔；金属容器、锡纸、带金边的碗不能放进去。\n带壳鸡蛋、密封瓶罐不能直接加热，会爆。\n加热不均匀时中途拿出来翻一下；加热后先敞口散一下热气再吃。' },
    { id: 'sugary_drinks', title: '少喝饮料 / 奶茶', keywords: ['碳酸饮料', '可乐', '奶茶', '少喝饮料'],
      answer: '一瓶普通可乐含糖约 35 克，一杯全糖奶茶更多——先改成三分糖或无糖。\n口渴首选白水、无糖茶或气泡水，水果比果汁更好。\n嘴馋时先喝一杯水等 10 分钟，多半没那么想喝了。' },
    { id: 'late_snack', title: '夜宵 / 睡前饿了', keywords: ['夜宵', '宵夜', '睡前饿了'],
      answer: '真饿的话选好消化的：温牛奶、酸奶、一小碗粥、一根香蕉。\n别吃烧烤、炸鸡、辣条这类油腻辛辣的，会影响睡眠和胃。\n尽量在睡前 2 小时吃完，吃完刷牙，第二天不会后悔。' },
    { id: 'aircon', title: '吹空调', keywords: ['空调', '空调病', '吹空调'],
      answer: '温度设在 26℃ 左右，别对着人直吹，窗边留一点缝隙或不定期开窗换气。\n加湿器或放一盆水，避免嗓子眼睛干；睡觉盖好肚子和脚。\n出一身汗回来先擦干再进空调房，别立刻对着冷风吹。' },
    { id: 'damp_mold', title: '潮湿 / 发霉', keywords: ['发霉', '除湿', '回南天', '潮湿'],
      answer: '潮湿天关窗、开空调除湿或除湿机，衣柜放除湿盒，晴天再开窗通风。\n衣服被子有霉味就彻底洗净晾干（或烘干），别闷在洗衣机里。\n墙角霉斑用稀释的 84 消毒液（戴手套、通风）擦掉。' },
    { id: 'oil_stain', title: '衣服油渍怎么洗', keywords: ['油渍', '衣服油', '去油污'],
      answer: '越快处理越好：先用餐巾纸吸掉多余油，再用洗洁精干涂在油渍上轻揉。\n静置几分钟后用温水搓洗冲净，再正常放洗衣机。\n已经干了的顽固油渍多涂一次洗洁精或小苏打，别直接丢进水里。' },
    { id: 'blood_stain', title: '衣服沾血怎么洗', keywords: ['血渍', '衣服有血', '血迹怎么洗'],
      answer: '立刻用冷水冲（热水会让血凝固洗不掉），加点肥皂轻搓。\n顽固的用双氧水或专用血渍洗衣液浸泡后再洗。\n口罩、内衣这类接触血液的别混洗。' },
    { id: 'drain_clog', title: '下水道堵了', keywords: ['下水道', '地漏堵', '堵了'],
      answer: '先清理地漏口的头发杂物；轻微堵塞可用皮搋子反复按压。\n往下水道倒半杯小苏打再倒一杯白醋，等 15 分钟后用热水冲。\n别把油污厨余直接倒进下水道，养成装滤网的习惯。' },
    { id: 'fridge_smell', title: '冰箱异味', keywords: ['冰箱异味', '冰箱臭', '冰箱除味'],
      answer: '先清空检查过期食物和酱料，擦干净内壁。\n放小苏打粉、活性炭包、橘子皮或几块柠檬吸附异味，定期更换。\n食物尽量密封存放，一周左右清理一次冰箱就不会有味道。' },
    { id: 'mirror_fog', title: '镜子起雾', keywords: ['镜子起雾', '玻璃起雾', '防雾'],
      answer: '洗澡前用洗洁精或沐浴露薄薄涂一层镜子，再用干布擦匀，基本能防雾。\n也可以用湿毛巾擦一遍后立刻用干毛巾擦干。\n浴室装一个排气扇或洗完开门通风，雾气散得快。' },
    { id: 'phone_slow', title: '手机卡顿 / 内存不够', keywords: ['手机卡', '手机慢', '清理手机', '内存不足'],
      answer: '先清微信缓存和相册里的重复照片/视频，把大文件备份到电脑或云盘。\n删掉不用的 App，关闭后台自启动。\n定期重启手机；如果还是卡，检查存储是否快满了，留出至少 10% 空间。' },
    { id: 'wifi_slow', title: 'WiFi 慢 / 网络卡', keywords: ['wifi慢', '网速慢', '网络卡', 'wifi'],
      answer: '路由器放在开阔的高处，别塞柜子里，离微波炉、鱼缸远点。\n可以重启路由器；老路由器考虑换到 5GHz 频段，穿墙多则用 2.4GHz。\n测速对比看看是宽带问题还是设备问题，多人同时下载/看视频也会拖慢。' },
    { id: 'zipper', title: '拉链卡住', keywords: ['拉链卡', '拉链坏了'],
      answer: '别硬拽，先把布边从拉链里慢慢推出来。\n用铅笔芯或蜡烛、肥皂在齿上轻轻抹一点，就能顺滑很多。\n拉链头松了可以用钳子轻捏紧一点；线头卡住就剪掉。' },
    { id: 'shoe_smell', title: '鞋子臭 / 脚臭', keywords: ['鞋子臭', '脚臭', '鞋臭'],
      answer: '鞋别连续穿两天，换下来放通风处晾；袜子选纯棉透气的每天换。\n鞋里塞除臭包、干茶叶包或撒一点小苏打，第二天拍掉。\n洗脚后彻底擦干脚趾缝，脚汗多可多备一双鞋轮换。' },
    { id: 'sweater_pill', title: '毛衣起球', keywords: ['起球', '毛衣起球'],
      answer: '用毛球修剪器轻轻推过表面，别用手扯，会越扯越多。\n洗毛衣时翻面、装入洗衣袋、用羊毛档或冷水轻柔手洗。\n减少和粗糙外套摩擦，收纳时平铺或卷起来别挂着。' },
    { id: 'white_clothes', title: '白衣服发黄', keywords: ['白衣服发黄', '衣服发黄', '白衬衫发黄'],
      answer: '发黄的白衣用温水加彩漂/氧净浸泡 30~60 分钟再正常洗。\n汗渍处先涂一点洗洁精或洗衣液干搓，千万别用 84 漂所有面料。\n洗完立刻晾晒，别湿着堆在洗衣机里焖一夜。' },
    { id: 'package_privacy', title: '快递单隐私', keywords: ['快递单', '隐私', '个人信息'],
      answer: '丢快递盒前用黑色马克笔涂掉或用热敏纸刮/酒精擦掉姓名、电话、地址。\n外卖和快递的收件名可以用化名，地址写到小区或驿站即可。\n陌生二维码别扫，丢弃前先把个人信息处理掉。' },
    /* ---- 出行与安全 ---- */
    { id: 'elevator_stuck', title: '被困电梯', keywords: ['电梯', '被困电梯', '电梯故障'],
      answer: '保持冷静，按电梯内的警铃/对讲按钮或用手机拨打 119/物业电话，说清位置。\n不要撬门、不要爬出轿厢，电梯有防坠落装置。\n听到外面有人时再呼救，保存体力等待救援。' },
    { id: 'fire_escape', title: '火灾逃生', keywords: ['火灾', '着火', '起火'], seeDoctor: true,
      answer: '第一时间拨打 119，小火可用灭火器扑救，火势大立刻撤离。\n逃生时弯腰低姿、用湿毛巾捂住口鼻，走安全通道，别坐电梯。\n身上着火就地打滚压灭火焰，出到安全区域后再求救，不要贪恋财物。' },
    { id: 'earthquake', title: '地震怎么办', keywords: ['地震', '地震怎么办'],
      answer: '室内就近躲在结实的桌子下或承重墙角，护住头颈，远离窗户和高大家具。\n震感停止后走楼梯有序撤离，别乘电梯，到空旷地带。\n户外远离建筑、广告牌和电线杆。' },
    { id: 'gas_leak', title: '燃气泄漏', keywords: ['燃气', '煤气', '煤气味'],
      answer: '闻到煤气味先关阀门，立刻打开门窗通风，不要开灯、不要打电话、不要按门铃或使用任何电器。\n迅速离开室内到室外安全处，再拨打燃气公司抢修电话或 119。\n人员有头晕恶心尽快到通风处休息，严重时就医。' },
    { id: 'scam', title: '防诈骗', keywords: ['诈骗', '电信诈骗', '被骗'], seeDoctor: false,
      answer: '凡是让你转账到「安全账户」、刷单返利、冒充公检法/客服说账户异常的都是诈骗。\n正规平台客服不会索要验证码，验证码谁都不能给。\n真被骗了立刻拨打 110 并联系银行冻结账户，保留聊天和转账记录。' },
    { id: 'pet_bite', title: '被猫狗抓咬伤', keywords: ['猫抓', '狗咬', '被猫抓', '被狗咬'], seeDoctor: true,
      answer: '立刻用肥皂水和流动清水交替冲洗伤口至少 15 分钟，再用碘伏消毒，别包扎太紧。\n尽快去接种门诊评估狂犬疫苗/破伤风，越早越好。\n观察动物状况；伤口红肿发热及时就医。' },
    /* ---- 小技巧 ---- */
    { id: 'plants', title: '养绿植叶子发黄', keywords: ['绿植', '养花', '植物叶子黄'],
      answer: '先判断浇水：土干裂是缺水，发黄且土一直湿多半是浇多了烂根。\n绿萝、吊兰放明亮散射光处，别暴晒也别放卫生间没光的地方。\n黄叶及时剪掉，见干见湿、薄肥勤施就好。' },
    { id: 'gift', title: '送礼送什么', keywords: ['送礼', '礼物', '送什么'],
      answer: '投其所好 > 价格：想想对方最近在忙什么、缺什么、爱吃什么。\n拿不准就选消耗品（茶叶、咖啡、水果礼盒、香薰）比摆件实用。\n礼物附一张手写小卡片，比贵重的礼物更让人记住。' },
  ];

  /* ---------- 生成丰富的默认演示状态 ---------- */
  function createDemoState() {
    const today = todayKey();
    const now = new Date();
    const weekday = now.getDay() === 0 ? 7 : now.getDay();
    const prevWeekday = weekday === 1 ? 2 : weekday;
    const due1 = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 30);
    const due2 = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 16, 0);
    const due3 = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 30);

    return {
      userName: '小黄同学',
      gender: 'female', // female | male —— 影响健身/运动的推荐侧重
      occupationId: 'office', // 职业自适应默认模块
      occupationChosen: false,
      theme: 'light',
      feedbackHistory: [], // auto | light | dark
      soundEnabled: true,
      ambientNoise: false,
      notificationsEnabled: false,
      moods: {},
      pet: {
        xRatio: 0.92,
        yRatio: 0.76,
        hidden: false,
        energy: 82,
        intimacy: 15,
        appearance: 'blob', // blob | dragon | cat | dog
      },
      homeFilter: 'all', // all | health | daily
      moduleOrder: MODULE_REGISTRY.map(m => m.id),
      enabledModules: Object.fromEntries(MODULE_REGISTRY.map(m => [m.id, true])),
      weather: {
        city: '杭州 · 西湖区',
        condition: '多云转晴',
        temperature: 22,
        tempMin: 15,
        tempMax: 24,
        precip: 10,
        uvIndex: 5,
        windDay: 14,
        aqi: 42,
        aqiCategory: '优',
        hourly: [
          { time: '08:00', temp: 16, icon: 'cloudy' },
          { time: '11:00', temp: 20, icon: 'partly' },
          { time: '14:00', temp: 24, icon: 'sun' },
          { time: '17:00', temp: 22, icon: 'partly' },
          { time: '20:00', temp: 18, icon: 'cloudy' },
          { time: '23:00', temp: 16, icon: 'night' },
        ],
        forecast: [
          { date: today, day: '今天', text: '多云转晴', min: 15, max: 24, precip: 10 },
          { date: addDaysKey(1), day: '明天', text: '晴朗微风', min: 14, max: 25, precip: 0 },
          { date: addDaysKey(2), day: '后天', text: '小雨降温', min: 12, max: 18, precip: 75 },
          { date: addDaysKey(3), day: '周四', text: '阴转多云', min: 13, max: 20, precip: 20 },
          { date: addDaysKey(4), day: '周五', text: '晴', min: 14, max: 23, precip: 5 },
        ],
      },
      tasks: [
        { id: 't1', title: '整理本周工作复盘 PPT', category: 'work', priority: 1, done: false, dueAt: due2.toISOString() },
        { id: 't2', title: '取快递 & 买蓝莓酸奶', category: 'life', priority: 2, done: false, dueAt: due3.toISOString() },
        { id: 't3', title: '回复导师项目邮件', category: 'work', priority: 1, done: true, dueAt: due1.toISOString() },
        { id: 't4', title: '预约周末口腔常规检查', category: 'life', priority: 3, done: false, dueAt: null },
      ],
      memos: [
        { id: 'm1', title: '周末短途徒步清单', content: '明天10点集合：带轻便冲锋衣、750ml 保温杯、防晒帽、充电宝。', pinned: true, updatedAt: now.toISOString() },
        { id: 'm2', title: '设计灵感笔记', content: '液态玻璃卡片的左上角高光需要比右下角更亮，才能在浅色极光上做出折射深度。', pinned: false, updatedAt: new Date(now.getTime() - 3600000 * 5).toISOString() },
      ],
      medicines: [
        { id: 'med1', name: '复合维生素 D3', dose: '1 粒 · 随早餐', time: '08:30', takenDates: { [today]: true } },
        { id: 'med2', name: '深海鱼油 Omega-3', dose: '1 粒 · 晚饭后', time: '19:30', takenDates: {} },
      ],
      meals: {
        variant: 0,
        prefs: {
          goal: 'maintain', // maintain | fatLoss | muscle | shape
          allergies: [],
          people: 1,
          ingredients: '',
          minutes: 30,
          feel: 'normal', // normal | period | tired | cold
          sweetTooth: false,
          demandText: '',
        },
        logs: {
          [today]: { breakfast: true, lunch: true, dinner: false, note: '午餐少盐' },
        },
      },
      fitness: {
        variant: 0,
        prefs: {
          goal: 'shape', // fatLoss | muscle | shape
          level: 'beginner', // beginner | trained
          minutes: 15,
          focus: 'full', // full | chest | back | legs | arms | recovery
          equipment: 'none',
          quiet: false,
          feel: 'normal', // normal | tired | sore
          demandText: '',
        },
        logs: {
          [today]: { done: false, minutes: null, calories: null, intensity: null },
          [addDaysKey(-1)]: { done: true, minutes: 25, calories: 185, intensity: '中等' },
          [addDaysKey(-3)]: { done: true, minutes: 30, calories: 260, intensity: '高' },
        },
      },
      sleep: {
        targetHours: 8,
        bedTime: '23:15',
        wakeTime: '07:15',
        variant: 0,
        demandText: '',
        logs: {
          [today]: { hours: 7.5, bedTime: '23:40', wakeTime: '07:10', napMinutes: 15 },
          [addDaysKey(-1)]: { hours: 6.5, bedTime: '00:45', wakeTime: '07:15', napMinutes: 20 },
          [addDaysKey(-2)]: { hours: 8.2, bedTime: '23:05', wakeTime: '07:17', napMinutes: 0 },
        },
        screen: {
          enabled: true,
          events: [], // [{ state: 'on'|'off', ts }]，屏幕亮灭事件
          sessions: [], // 分析得到的睡眠片段
          lastAnalyzedAt: null,
        },
      },
      period: {
        cycleLength: 28,
        lastStartDate: addDaysKey(-10),
        painToday: 0,
        demandText: '',
      },
      entertainment: {
        prefs: { mood: 'relax', minutes: 30 },
        logs: {},
      },
      sports: {
        prefs: { type: '全部', venue: '不限', minutes: 30, feel: 'normal', note: '' },
        logs: {},
        runs: [], // 跑步记录：{ id, date, startTs, durationSec, distanceM, paceSecPerKm, points:[{lat,lng,t}] }
      },
      work: {
        weekNumber: 12,
        periodStarts: ['08:00', '08:55', '10:00', '10:55', '14:00', '14:55', '16:00', '16:55'],
        periodMinutes: 45,
        slots: [
          { id: 'c1', name: '人机交互与界面设计', teacher: '林教授', location: '设计楼 302', weekday, startPeriod: 3, endPeriod: 4, color: '#60798C', weeks: '1-16' },
          { id: 'c2', name: '认知心理学导论', teacher: '陈老师', location: '教三 208', weekday, startPeriod: 5, endPeriod: 6, color: '#5C93B8', weeks: '1-16' },
          { id: 'c3', name: '机器学习实战', teacher: '王博士', location: '信工楼 415', weekday: prevWeekday === weekday ? (weekday % 7) + 1 : prevWeekday, startPeriod: 1, endPeriod: 2, color: '#6B9B6E', weeks: '1-16' },
        ],
      },
      wardrobe: {
        variant: 0,
        prefs: { style: 'casual' }, // casual | commute | formal
        items: [
          { id: 'w1', name: '米白针织薄开衫', category: 'outer', color: '米白', colorHex: '#F3EFE6', warmth: 3, wearCount: 4 },
          { id: 'w2', name: '雾霾蓝纯棉长袖 T', category: 'top', color: '蓝', colorHex: '#7A99B8', warmth: 2, wearCount: 6 },
          { id: 'w3', name: '燕麦色重磅卫衣', category: 'top', color: '燕麦', colorHex: '#DDD5C7', warmth: 3, wearCount: 2 },
          { id: 'w4', name: '深炭灰直筒休闲裤', category: 'bottom', color: '灰', colorHex: '#4B5563', warmth: 3, wearCount: 5 },
          { id: 'w5', name: '德训复古小白鞋', category: 'shoes', color: '白', colorHex: '#E5E7EB', warmth: 2, wearCount: 8 },
          { id: 'w6', name: '焦糖色防风夹克', category: 'outer', color: '棕', colorHex: '#A46444', warmth: 4, wearCount: 1 },
        ],
      },
      customModules: [
        {
          id: 'cm_water',
          name: '每日饮水',
          color: '#0E7490',
          icon: 'water',
          checkIns: { [addDaysKey(-2)]: true, [addDaysKey(-1)]: true },
        },
      ],
      aiConfig: {
        mode: 'local', // local | cloud
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        model: 'deepseek-chat',
        assistantName: '小智',
        includeContext: true,
        includePeriod: false,
      },
      aiMessages: [
        {
          id: 'ai_welcome',
          role: 'assistant',
          badge: '本地模式',
          content: '你好！我是小智。\n目前运行在「纯本地模式」——无需联网或 API Key，我会结合你的睡眠、待办、天气、服药与课表直接给你建议。你可以直接点下面示例问题，或输入任何想法。',
          createdAt: now.toISOString(),
        },
      ],
    };
  }

  function createEmptyState() {
    const base = createDemoState();
    base.tasks = [];
    base.memos = [];
    base.medicines = [];
    base.meals.logs = {};
    base.fitness.logs = {};
    base.sleep.logs = {};
    base.period.lastStartDate = null;
    base.entertainment.logs = {};
    base.sports.logs = {};
    base.work.slots = [];
    base.wardrobe.items = [];
    base.customModules = [];
    return base;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const init = createDemoState();
        saveState(init);
        return init;
      }
      const parsed = JSON.parse(raw);
      // 迁移：旧默认「auto」现在统一回落到浅色，避免夜间自动切暗色让用户误以为颜色变了
      if (parsed.theme === 'auto') parsed.theme = 'light';
      if (!parsed.occupationId) parsed.occupationId = 'office';
      if (typeof parsed.occupationChosen !== 'boolean') parsed.occupationChosen = false;
      if (!Array.isArray(parsed.cardOrder) || !parsed.cardOrder.length) {
        const cp = getOccupationPreset(parsed.occupationId);
        parsed.cardOrder = (cp.cardOrder || cp.moduleOrder || []).slice();
      }
      if (parsed.sleep && !parsed.sleep.screen) parsed.sleep.screen = { enabled: true, events: [], sessions: [], lastAnalyzedAt: null };
      if (parsed.sports && !Array.isArray(parsed.sports.runs)) parsed.sports.runs = [];
      if (parsed.sports && !parsed.sports.logs) parsed.sports.logs = {};
      if (parsed.sports && !parsed.sports.prefs) parsed.sports.prefs = { type: '全部', venue: '不限', minutes: 30, feel: 'normal', note: '' };
      if (parsed.sleep && !parsed.sleep.logs) parsed.sleep.logs = {};
      if (parsed.sleep && !parsed.sleep.bedTime) parsed.sleep.bedTime = '23:15';
      if (!Array.isArray(parsed.feedbackHistory)) parsed.feedbackHistory = [];
      if (parsed.period && parsed.period.painToday == null) parsed.period.painToday = 0;
      if (parsed.period && typeof parsed.period.demandText !== 'string') parsed.period.demandText = '';
      if (parsed.meals && parsed.meals.prefs && typeof parsed.meals.prefs.demandText !== 'string') parsed.meals.prefs.demandText = '';
      if (parsed.fitness && parsed.fitness.prefs && typeof parsed.fitness.prefs.demandText !== 'string') parsed.fitness.prefs.demandText = '';
      if (parsed.sleep && typeof parsed.sleep.demandText !== 'string') parsed.sleep.demandText = '';
      // 迁移：新版本新增的内置模块（如「运动」）补进旧存档的模块列表与开关
      if (parsed.moduleOrder && Array.isArray(parsed.moduleOrder)) {
        MODULE_REGISTRY.forEach(m => { if (!parsed.moduleOrder.includes(m.id)) parsed.moduleOrder.push(m.id); });
      }
      if (parsed.enabledModules && typeof parsed.enabledModules === 'object') {
        MODULE_REGISTRY.forEach(m => { if (typeof parsed.enabledModules[m.id] === 'undefined') parsed.enabledModules[m.id] = true; });
      }
      // 迁移：旧自定义模块补齐结构化方案与记录字段，避免空壳
      if (Array.isArray(parsed.customModules)) {
        parsed.customModules.forEach(cm => {
          if (!cm || !cm.name) return;
          if (!cm.records) cm.records = {};
          if (!cm.checkIns) cm.checkIns = {};
          if (!cm.plan || !Array.isArray(cm.plan.dailyTips) || !cm.plan.dailyTips.length) {
            const oldIcon = cm.icon, oldColor = cm.color;
            cm.plan = buildCustomModulePlan({ name: cm.name, category: cm.category || 'auto', extra: '' });
            if (oldIcon) cm.plan.icon = oldIcon;
            if (oldColor) cm.plan.color = oldColor;
          }
        });
      }
      return Object.assign(createDemoState(), parsed);
    } catch (_) {
      return createDemoState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (_) {
      // 隐私模式或配额异常：调用方可通过返回值判断是否真正保存成功
      return false;
    }
  }

  /* ---------- 领域计算引擎 ---------- */
  function buildWeatherAdvice(w) {
    const t = w.temperature;
    const umbrella = (w.condition || '').includes('雨') || (w.precip || 0) >= 35;
    let clothing = '薄长袖 + 轻外套';
    if (t >= 27) clothing = '短袖透气衣物，注意防晒';
    else if (t >= 21) clothing = '长袖衬衫或薄针织，早晚可搭外搭';
    else if (t >= 14) clothing = '卫衣/薄针织 + 防风外套';
    else clothing = '加厚外套或羽绒内胆';
    const sun = (w.uvIndex || 0) >= 6 ? '紫外线较强，建议防晒' : '紫外线温和，日常即可';
    const headline = `${t}°C ${w.condition}：${umbrella ? '记得带伞，' : ''}${clothing}`;
    return { clothing, umbrella, sun, headline };
  }

  /* ---------- 吃饭偏好与推荐 ---------- */
  const MEAL_GOALS = [
    { key: 'maintain', label: '维持均衡' },
    { key: 'fatLoss', label: '减脂' },
    { key: 'muscle', label: '增肌' },
    { key: 'shape', label: '塑形' },
  ];
  const ALLERGEN_OPTIONS = ['乳糖', '麸质', '鸡蛋', '大豆', '海鲜', '花生', '坚果'];
  const MEAL_FEELS = [
    { key: 'normal', label: '正常' },
    { key: 'period', label: '生理期' },
    { key: 'tired', label: '疲惫' },
    { key: 'cold', label: '感冒' },
  ];

  /* ---------- 家常菜数据库：按食材匹配 ---------- */
  const DISH_DATABASE = [
    { name: '西红柿炒鸡蛋', ing: ['西红柿', '鸡蛋'], min: 10 },
    { name: '西红柿鸡蛋面', ing: ['西红柿', '鸡蛋', '面条'], min: 12 },
    { name: '番茄蛋汤', ing: ['西红柿', '鸡蛋'], min: 10 },
    { name: '韭菜炒鸡蛋', ing: ['韭菜', '鸡蛋'], min: 10 },
    { name: '青椒土豆丝', ing: ['土豆', '青椒'], min: 12 },
    { name: '酸辣土豆丝', ing: ['土豆', '辣椒'], min: 12 },
    { name: '土豆泥', ing: ['土豆'], min: 15 },
    { name: '土豆炖牛肉', ing: ['土豆', '牛肉'], min: 45 },
    { name: '番茄炖牛腩', ing: ['西红柿', '牛肉'], min: 60 },
    { name: '清炒西兰花', ing: ['西兰花', '蒜'], min: 8 },
    { name: '鸡胸肉炒西兰花', ing: ['鸡胸肉', '西兰花'], min: 15 },
    { name: '蒜蓉油麦菜', ing: ['油麦菜', '蒜'], min: 6 },
    { name: '醋溜白菜', ing: ['白菜', '蒜'], min: 10 },
    { name: '炒青菜', ing: ['青菜', '蒜'], min: 6 },
    { name: '麻婆豆腐', ing: ['豆腐', '肉末'], min: 15 },
    { name: '番茄炒豆腐', ing: ['西红柿', '豆腐'], min: 12 },
    { name: '紫菜蛋花汤', ing: ['紫菜', '鸡蛋'], min: 8 },
    { name: '青椒炒肉', ing: ['青椒', '猪肉'], min: 15 },
    { name: '青椒肉丝', ing: ['青椒', '肉丝'], min: 12 },
    { name: '胡萝卜炒肉', ing: ['胡萝卜', '猪肉'], min: 12 },
    { name: '红烧鸡翅', ing: ['鸡翅', '姜'], min: 25 },
    { name: '可乐鸡翅', ing: ['鸡翅', '可乐'], min: 25 },
    { name: '清蒸鲈鱼', ing: ['鲈鱼', '姜', '葱'], min: 20 },
    { name: '白灼虾', ing: ['虾'], min: 10 },
    { name: '蒜蓉粉丝蒸虾', ing: ['虾', '粉丝', '蒜'], min: 15 },
    { name: '蛋炒饭', ing: ['米饭', '鸡蛋', '葱'], min: 10 },
    { name: '煎蛋', ing: ['鸡蛋'], min: 3 },
    { name: '葱爆牛肉', ing: ['牛肉', '葱'], min: 15 },
    { name: '宫保鸡丁', ing: ['鸡胸肉', '花生', '辣椒'], min: 20 },
    { name: '凉拌黄瓜', ing: ['黄瓜', '蒜'], min: 5 },
    { name: '冬瓜排骨汤', ing: ['冬瓜', '排骨'], min: 30 },
    { name: '红烧茄子', ing: ['茄子'], min: 15 },
    { name: '鱼香茄子', ing: ['茄子', '猪肉'], min: 20 },
    { name: '肉末茄子', ing: ['茄子', '肉末'], min: 20 },
    { name: '地三鲜', ing: ['茄子', '土豆', '青椒'], min: 20 },
    { name: '番茄土豆汤', ing: ['西红柿', '土豆'], min: 15 },
    { name: '番茄炒蛋盖饭', ing: ['西红柿', '鸡蛋', '米饭'], min: 12 },
    { name: '冬瓜汤', ing: ['冬瓜'], min: 15 },
    { name: '肉末冬瓜', ing: ['冬瓜', '肉末'], min: 20 },
    { name: '清炒冬瓜', ing: ['冬瓜', '蒜'], min: 10 },
    { name: '青椒炒蛋', ing: ['青椒', '鸡蛋'], min: 10 },
    { name: '洋葱炒蛋', ing: ['洋葱', '鸡蛋'], min: 10 },
    { name: '番茄炒菜花', ing: ['西红柿', '菜花'], min: 15 },
    { name: '干煸豆角', ing: ['豆角'], min: 15 },
    { name: '鱼香肉丝', ing: ['猪肉', '胡萝卜', '青椒'], min: 20 },
    { name: '回锅肉', ing: ['猪肉', '青椒'], min: 20 },
    { name: '糖醋排骨', ing: ['排骨'], min: 35 },
    { name: '蒸蛋羹', ing: ['鸡蛋'], min: 12 },
    { name: '蒜薹炒肉', ing: ['蒜薹', '猪肉'], min: 15 },
    { name: '豆角焖面', ing: ['豆角', '面条'], min: 25 },
    { name: '葱油拌面', ing: ['面条', '葱'], min: 10 },
    { name: '牛奶燕麦粥', ing: ['牛奶', '燕麦'], min: 8 },
    { name: '鸡蛋三明治', ing: ['面包', '鸡蛋', '生菜'], min: 8 },
    { name: '菠菜蛋花汤', ing: ['菠菜', '鸡蛋'], min: 10 },
    { name: '清炒豆芽', ing: ['豆芽'], min: 8 },
    { name: '凉拌木耳', ing: ['木耳', '蒜'], min: 10 },
    // ---- 主食 / 早餐 ----
    { name: '小米粥', ing: ['小米'], min: 20 },
    { name: '白粥', ing: ['大米'], min: 25 },
    { name: '扬州炒饭', ing: ['米饭', '鸡蛋', '胡萝卜', '火腿'], min: 15 },
    { name: '炒面', ing: ['面条', '青菜', '鸡蛋'], min: 15 },
    { name: '阳春面', ing: ['面条', '葱'], min: 10 },
    { name: '猪肉白菜饺子', ing: ['面粉', '猪肉', '白菜'], min: 40 },
    { name: '鲜肉馄饨', ing: ['面粉', '猪肉', '葱'], min: 30 },
    { name: '葱油饼', ing: ['面粉', '葱'], min: 20 },
    { name: '水煮蛋', ing: ['鸡蛋'], min: 8 },
    { name: '荷包蛋', ing: ['鸡蛋'], min: 5 },
    { name: '手抓饼夹蛋', ing: ['手抓饼', '鸡蛋'], min: 8 },
    { name: '烤红薯', ing: ['红薯'], min: 30 },
    { name: '蒸玉米', ing: ['玉米'], min: 20 },
    { name: '燕麦牛奶杯', ing: ['燕麦', '牛奶'], min: 5 },
    // ---- 蔬菜 ----
    { name: '蒜蓉空心菜', ing: ['空心菜', '蒜'], min: 8 },
    { name: '清炒芹菜', ing: ['芹菜', '蒜'], min: 10 },
    { name: '凉拌海带丝', ing: ['海带', '蒜'], min: 10 },
    { name: '清炒藕片', ing: ['莲藕'], min: 10 },
    { name: '糖醋藕片', ing: ['莲藕'], min: 12 },
    { name: '清炒西葫芦', ing: ['西葫芦', '蒜'], min: 8 },
    { name: '凉拌西兰花', ing: ['西兰花', '蒜'], min: 10 },
    { name: '香菇青菜', ing: ['香菇', '青菜'], min: 10 },
    { name: '蒜蓉菠菜', ing: ['菠菜', '蒜'], min: 6 },
    { name: '清炒苦瓜', ing: ['苦瓜', '蒜'], min: 10 },
    { name: '凉拌豆腐丝', ing: ['豆腐', '黄瓜'], min: 8 },
    { name: '家常豆腐', ing: ['豆腐', '青椒'], min: 15 },
    { name: '红烧豆腐', ing: ['豆腐', '葱'], min: 15 },
    { name: '皮蛋豆腐', ing: ['皮蛋', '豆腐'], min: 8 },
    { name: '白菜炖豆腐', ing: ['白菜', '豆腐'], min: 20 },
    // ---- 肉蛋禽 ----
    { name: '红烧肉', ing: ['猪肉'], min: 50 },
    { name: '青椒炒牛肉', ing: ['青椒', '牛肉'], min: 15 },
    { name: '水煮牛肉', ing: ['牛肉', '豆芽', '辣椒'], min: 30 },
    { name: '辣子鸡', ing: ['鸡胸肉', '辣椒'], min: 25 },
    { name: '白切鸡', ing: ['鸡腿', '姜'], min: 30 },
    { name: '卤鸡腿', ing: ['鸡腿'], min: 35 },
    { name: '香菇滑鸡', ing: ['香菇', '鸡胸肉'], min: 20 },
    { name: '香菇炒肉', ing: ['香菇', '猪肉'], min: 15 },
    { name: '豆芽炒肉', ing: ['豆芽', '猪肉'], min: 12 },
    { name: '白菜炒肉', ing: ['白菜', '猪肉'], min: 12 },
    { name: '蒜苗炒肉', ing: ['蒜苗', '猪肉'], min: 12 },
    { name: '苦瓜炒蛋', ing: ['苦瓜', '鸡蛋'], min: 10 },
    { name: '丝瓜炒蛋', ing: ['丝瓜', '鸡蛋'], min: 10 },
    { name: '虾仁炒蛋', ing: ['虾', '鸡蛋'], min: 10 },
    { name: '排骨炖土豆', ing: ['排骨', '土豆'], min: 45 },
    { name: '玉米排骨汤', ing: ['玉米', '排骨'], min: 45 },
    { name: '莲藕排骨汤', ing: ['莲藕', '排骨'], min: 50 },
    // ---- 水产 ----
    { name: '红烧鱼', ing: ['鱼', '姜'], min: 25 },
    { name: '干烧带鱼', ing: ['带鱼', '姜'], min: 25 },
    { name: '清炒虾仁', ing: ['虾', '黄瓜'], min: 12 },
    { name: '蒜蓉蒸扇贝', ing: ['扇贝', '蒜'], min: 15 },
    { name: '酸菜鱼', ing: ['鱼', '酸菜'], min: 35 },
  ];

  const ING_ALIASES = {
    '西红柿': '番茄', '洋芋': '土豆', '马铃薯': '土豆', '花菜': '菜花',
    '肉丝': '猪肉', '肉末': '猪肉', '肉片': '猪肉', '瘦肉': '猪肉', '五花肉': '猪肉',
    '鸡胸': '鸡胸肉', '鸡胸脯': '鸡胸肉', '蛋': '鸡蛋', '土鸡蛋': '鸡蛋',
  };
  function normalizeIng(s) {
    const t = String(s || '').trim();
    return ING_ALIASES[t] || t;
  }

  function matchDishes(ingredientText) {
    const raw = String(ingredientText || '').split(/[,，、;；\s]+/).map(s => s.trim()).filter(Boolean);
    if (!raw.length) return [];
    const haveSet = new Set(raw.map(normalizeIng));
    const results = [];
    for (const d of DISH_DATABASE) {
      const matched = d.ing.filter(i => haveSet.has(normalizeIng(i)));
      if (!matched.length) continue;
      const missing = d.ing.filter(i => !matched.includes(i));
      const ratio = matched.length / d.ing.length;
      results.push({ ...d, matched, missing, ratio, score: matched.length * 10 + ratio });
    }
    // 贪心挑选：优先「食材齐全、匹配多」的菜，同时惩罚重复使用同一食材的菜，
    // 让推荐尽量覆盖不同食材、不围着某一样（比如土豆）转。
    const picked = [];
    const used = {};
    const pool = results.slice();
    while (pool.length && picked.length < 6) {
      for (const c of pool) {
        const repeated = c.matched.reduce((s, m) => s + (used[normalizeIng(m)] || 0), 0);
        c._score = c.matched.length * 10 + c.ratio * 6 - repeated * 9;
        if (c.ratio < 1) c._score -= 12; // 食材齐全的优先
      }
      pool.sort((a, b) => b._score - a._score);
      const pick = pool.shift();
      picked.push(pick);
      pick.matched.forEach(m => { const k = normalizeIng(m); used[k] = (used[k] || 0) + 1; });
    }
    return picked;
  }

  const ALLERGEN_FOOD_TOKENS = {
    '乳糖': ['牛奶', '酸奶', '奶酪', '黄油', '奶油', '芝士', '炼乳', '奶粉', '乳清', '拿铁'],
    '乳制品': ['牛奶', '酸奶', '奶酪', '黄油', '奶油', '芝士', '炼乳', '奶粉', '乳清', '拿铁'],
    '麸质': ['面粉', '面条', '面包', '馒头', '饺子', '馄饨', '吐司', '面筋', '手抓饼', '葱油饼'],
    '鸡蛋': ['鸡蛋', '蛋清', '蛋黄', '蛋炒饭', '煎蛋', '蒸蛋', '蛋花', '荷包蛋'],
    '大豆': ['大豆', '豆腐', '豆浆', '豆干', '豆皮', '腐竹', '毛豆', '酱油'],
    '海鲜': ['虾', '鱼', '蟹', '扇贝', '蛤', '海鲜', '带鱼', '鲈鱼'],
    '花生': ['花生'],
    '坚果': ['坚果', '核桃', '杏仁', '腰果', '榛子'],
  };
  function allergenTokensFor(allergies) {
    const list = Array.isArray(allergies) ? allergies : [];
    const toks = new Set();
    list.forEach(a => {
      const key = String(a || '');
      Object.keys(ALLERGEN_FOOD_TOKENS).forEach(k => {
        if (key.includes(k)) ALLERGEN_FOOD_TOKENS[k].forEach(t => toks.add(t));
      });
    });
    return [...toks];
  }
  function hasAllergen(text, allergies) {
    const toks = allergenTokensFor(allergies);
    if (!toks.length) return false;
    const str = String(text || '');
    return toks.some(t => str.includes(t));
  }
  function isLactoseFree(allergies) {
    return (allergies || []).some(a => /乳糖|乳制品/.test(String(a)));
  }
  function lactoseSubstituteLine() {
    return '乳糖不耐平替：牛奶 → 无乳糖牛奶 / 无糖豆浆 / 燕麦奶；避开奶酪、黄油、奶油、奶茶、拿铁、奶油浓汤（大豆过敏者豆浆改燕麦奶）';
  }

  function buildMealRecommendation(prefs, state) {
    const _ignoreState = state || null;
    const p = prefs || {};
    const reasons = [];
    const people = p.people || 1;
    const minutes = p.minutes || 30;
    const allergies = p.allergies || [];

    // 1. 先按食材匹配：有食材就推荐能做的菜，不自说自话
    const allMatches = matchDishes(p.ingredients);
    const matches = allMatches.filter(m => !hasAllergen(m.name + ' ' + (m.ing || []).join(' '), allergies));
    const blockedDishes = allMatches.filter(m => hasAllergen(m.name + ' ' + (m.ing || []).join(' '), allergies));
    if (blockedDishes.length) reasons.push(`已按忌口排除：${blockedDishes.slice(0, 3).map(d => d.name).join('、')}`);
    if (isLactoseFree(allergies)) reasons.push(lactoseSubstituteLine());
    if (matches.length) {
      const full = matches.filter(m => m.ratio >= 1);
      const partial = matches.filter(m => m.ratio < 1);
      const dishes = [...full, ...partial].slice(0, 4);
      const ings = String(p.ingredients || '').split(/[,，、;；\s]+/).filter(Boolean);
      if (full.length) {
        reasons.push(`你现有 ${ings.join('、')}，现在就能做：${full.slice(0, 3).map(d => d.name).join('、')}`);
      } else {
        reasons.push(`你现有 ${ings.join('、')}，但都还差一点配料`);
      }
      if (partial.length) reasons.push(`差一点就能做的：${partial.slice(0, 3).map(d => `${d.name}（还缺${d.missing.join('、')}）`).join('、')}`);
      if (people > 1) reasons.push(`按 ${people} 人份量准备`);
      if (allergies.length) reasons.push(`已标记忌口：${allergies.join('、')}（请核对配料）`);
      return { mode: 'ingredients', dishes, plan: null, reasons, people, minutes, allergies };
    }
    if (allMatches.length && !matches.length) {
      reasons.push('现有食材匹配到的菜都含你的忌口，已全部排除；可补充其他食材或查看下方替代方案');
      return { mode: 'ingredients', dishes: [], plan: null, reasons, people, minutes, allergies };
    }

    // 2. 没输入食材 → 按目标/身体状态推荐固定方案
    let idx = 0;
    const goal = p.goal || 'maintain';
    if (goal === 'fatLoss') { idx = 1; reasons.push('目标减脂 → 低油少盐、高纤维方案'); }
    else if (goal === 'muscle') { idx = 2; reasons.push('目标增肌 → 高蛋白训练餐'); }
    else if (goal === 'shape') { idx = 0; reasons.push('目标塑形 → 均衡营养'); }
    else { reasons.push('维持期 → 均衡营养即可'); }

    const feel = p.feel || 'normal';
    if (feel === 'period') { idx = 3; reasons.push('生理期 → 换温和好消化的暖胃餐'); }
    else if (feel === 'cold') { idx = 3; reasons.push('感冒中 → 选暖胃舒缓、易消化'); }
    else if (feel === 'tired') { reasons.push('今天疲惫 → 优先快手省时做法'); }

    if (minutes <= 20) reasons.push('每餐只有 ' + minutes + ' 分钟 → 优先快手菜');
    if (people > 1) reasons.push('按 ' + people + ' 人份量准备');
    if (allergies.length) reasons.push('已标记忌口：' + allergies.join('、') + '（请核对菜品配料）');
    if (p.sweetTooth) reasons.push('偏好甜口 → 可加一份水果或酸奶');

    let plan = MEAL_PLANS[idx % MEAL_PLANS.length];
    if (isLactoseFree(allergies)) {
      const swap = (t) => String(t || '')
        .replace(/燕麦牛奶/g, '燕麦奶')
        .replace(/牛奶/g, '无糖豆浆')
        .replace(/酸奶/g, '无乳糖酸奶')
        .replace(/奶酪|黄油|奶油|芝士/g, '橄榄油/无乳糖替代');
      plan = Object.assign({}, plan, {
        name: plan.name + ' · 无乳制品版',
        tag: plan.tag + ' · 已排除乳制品',
        breakfast: Object.assign({}, plan.breakfast, { dish: swap(plan.breakfast.dish) }),
        lunch: Object.assign({}, plan.lunch, { dish: swap(plan.lunch.dish) }),
        dinner: Object.assign({}, plan.dinner, { dish: swap(plan.dinner.dish) }),
      });
      reasons.push('乳糖不耐 → 已排除乳制品：' + lactoseSubstituteLine());
    }
    return { mode: 'plan', idx: idx % MEAL_PLANS.length, plan, dishes: [], reasons, people, minutes, allergies };
  }

  /* ---------- 健身偏好与推荐 ---------- */
  const FITNESS_GOALS = [
    { key: 'fatLoss', label: '减脂' },
    { key: 'muscle', label: '增肌' },
    { key: 'shape', label: '塑形' },
  ];
  const FITNESS_LEVELS = [
    { key: 'beginner', label: '新手' },
    { key: 'trained', label: '有基础' },
  ];
  const FITNESS_FEELS = [
    { key: 'normal', label: '正常' },
    { key: 'tired', label: '疲惫' },
    { key: 'sore', label: '酸痛' },
  ];
  const FITNESS_EQUIPMENTS = [
    { key: 'none', label: '无器械' },
    { key: 'chair', label: '椅子' },
    { key: 'wall', label: '墙' },
    { key: 'band', label: '弹力带' },
    { key: 'dumbbell', label: '哑铃' },
  ];
  const FITNESS_FOCUSES = [
    { key: 'full', label: '全身' },
    { key: 'chest', label: '胸' },
    { key: 'back', label: '背' },
    { key: 'legs', label: '腿臀' },
    { key: 'arms', label: '肩臂' },
    { key: 'core', label: '核心' },
    { key: 'recovery', label: '恢复' },
  ];
  const FOCUS_GROUPS = {
    full: null,
    chest: ['胸', '臂'],
    back: ['背', '臂'],
    legs: ['腿', '臀'],
    arms: ['肩', '臂'],
    core: ['核心'],
    recovery: ['恢复'],
  };
  const NOISY_EXERCISES = { jumping_jack: true, mountain_climber: true };
  const EQUIPMENT_NEEDS = {
    db_bench: 'dumbbell', incline_bench: 'dumbbell', db_fly: 'dumbbell',
    db_row: 'dumbbell', db_press: 'dumbbell', lateral_raise: 'dumbbell', curl: 'dumbbell',
    band_row: 'band', inverted_row: 'table', wall_sit: 'wall',
    box_squat: 'chair', bench_dip: 'chair',
    hip_thrust: 'chair', step_up: 'chair',
  };
  // 自由输入里点名某个动作时的别名映射（统一走 matchLibraryNote）
  const FITNESS_EXERCISE_ALIASES = {
    '俯卧撑': ['knee_pushup', 'pushup', 'wall_pushup', 'close_pushup', 'tricep_pushup'],
    '深蹲': ['squat', 'box_squat', 'wall_sit'],
    '平板支撑': ['plank', 'side_plank'],
    '平板': ['plank', 'side_plank'],
    '卷腹': ['crunch'],
    '仰卧起坐': ['crunch'],
    '死虫': ['dead_bug'],
    '臀桥': ['glute_bridge'],
    '弓步': ['reverse_lunge'],
    '提踵': ['calf_raise'],
    '划船': ['db_row', 'band_row', 'towel_row'],
    '引体向上': ['superman', 'ytw'],
    '推举': ['db_press', 'lateral_raise'],
    '弯举': ['curl'],
    '臂屈伸': ['bench_dip', 'tricep_pushup'],
    '鸟狗': ['bird_dog'],
    '猫牛': ['cat_cow'],
    '婴儿式': ['child_pose'],
    '开合跳': ['jumping_jack'],
    '登山跑': ['mountain_climber'],
    '腹式呼吸': ['breathing'],
    '侧平板': ['side_plank'],
    '靠墙静蹲': ['wall_sit'],
    '靠墙天使': ['wall_angel'],
    '手臂绕环': ['arm_circles'],
    '臀推': ['hip_thrust', 'glute_bridge'],
    '蚌式': ['glute_clamshell'],
    '侧抬腿': ['side_leg_raise'],
    '相扑深蹲': ['sumo_squat'],
    '上台阶': ['step_up'],
    '举腿': ['leg_raise'],
    '自行车卷腹': ['bicycle_crunch'],
    '侧卧卷腹': ['side_crunch'],
    '空心支撑': ['hollow_hold'],
    '高抬腿': ['high_knees'],
    '波比跳': ['burpee'],
    '原地慢跑': ['jog_in_place'],
    '空击': ['shadow_boxing'],
    '墙面臂屈伸': ['wall_tricep'],
    '水瓶侧平举': ['water_bottle_raise'],
    '水瓶弯举': ['water_bottle_curl'],
    '背包划船': ['backpack_row'],
    '颈侧拉伸': ['neck_stretch'],
    '大腿后侧拉伸': ['hamstring_stretch'],
    '大腿前侧拉伸': ['quad_stretch'],
    '肩部拉伸': ['shoulder_stretch'],
    '泡沫轴': ['foam_roll'],
  };
  function findFitnessExercisesFromNote(note) {
    const t = String(note || '').trim().toLowerCase();
    if (!t) return [];
    const ids = new Set();
    // 直接包含动作名
    FITNESS_LIBRARY.forEach(ex => {
      if (t.includes(ex.name.toLowerCase())) ids.add(ex.id);
    });
    // 别名
    Object.keys(FITNESS_EXERCISE_ALIASES).forEach(k => {
      if (t.includes(k.toLowerCase())) FITNESS_EXERCISE_ALIASES[k].forEach(id => ids.add(id));
    });
    return FITNESS_LIBRARY.filter(ex => ids.has(ex.id));
  }

  const GENDER_OPTIONS = [
    { key: 'female', label: '女' },
    { key: 'male', label: '男' },
  ];
  const GROUP_ORDER_FEMALE = ['臀', '腿', '核心', '背', '肩', '胸', '臂', '心肺', '恢复'];
  const GROUP_ORDER_MALE = ['胸', '背', '核心', '腿', '肩', '臂', '臀', '心肺', '恢复'];

  function buildFitnessRecommendation(prefs, gender, state) {
    const p = Object.assign({}, prefs || {});
    const g = gender === 'male' ? 'male' : 'female';
    const reasons = [];
    let ctxPending = null;
    if (state) {
      const ctx = ContextResolver(state);
      if (ctx.periodEarly || ctx.periodSevere) ctxPending = `生理期第 ${ctx.cycleDay} 天${ctx.pain >= 6 ? ' · 痛经 ' + ctx.pain + '/10' : ''} → 今天改为垫上舒缓（RPE≤4、无跳跃）`;
      else if (ctx.sleepLow) ctxPending = `昨晚仅睡 ${ctx.sleepHours}h → 今天自动降为舒缓/拉伸，不安排高强度`;
      else if (ctx.highIntensityYesterday) ctxPending = '昨天做过高强度训练 → 今天不堆高强度，安排恢复';
      if (ctxPending) { p.feel = 'tired'; p.focus = 'recovery'; }
    }
    let goal = p.goal || 'shape';
    const level = p.level || 'beginner';
    const minutes = p.minutes || 15;
    let focus = p.focus || 'full';
    const equipment = p.equipment || 'none';
    const quiet = !!p.quiet;
    let feel = p.feel || 'normal';
    const note = String(p.note || '').trim();

    // 自由输入优先：直接根据用户描述驱动目标/部位/状态，放弃之前点选的内置推荐
    if (note) {
      goal = 'shape'; focus = 'full'; feel = 'normal';
      if (/减[肥脂]|瘦|燃脂|暴汗|出汗|体能/.test(note)) { goal = 'fatLoss'; reasons.push('按你说的「' + note + '」→ 减脂燃脂方向'); }
      if (/增肌|长肌肉|力量|壮|维度/.test(note)) { goal = 'muscle'; reasons.push('按你说的「' + note + '」→ 增肌力量方向'); }
      if (/肚|腹|核心|腰|马甲线|平板支撑|卷腹|仰卧起坐/.test(note)) { focus = 'core'; reasons.push('重点练核心/腹部'); }
      else if (/腿|臀|下肢|深蹲|弓步/.test(note)) { focus = 'legs'; reasons.push('重点练腿臀'); }
      else if (/胸|俯卧撑/.test(note)) { focus = 'chest'; reasons.push('重点练胸'); }
      else if (/背|划船|引体向上/.test(note)) { focus = 'back'; reasons.push('重点练背'); }
      else if (/手臂|臂|拜拜肉|肩|推举|弯举/.test(note)) { focus = 'arms'; reasons.push('重点练肩臂'); }
      if (/放松|拉伸|舒缓|不累|轻松|瑜伽|普拉提|柔韧|冥想|恢复/.test(note)) { feel = 'tired'; focus = 'recovery'; reasons.push('按你说的「' + note + '」→ 以放松舒缓为主'); }
    }

    let variant = 0;
    if (goal === 'fatLoss') { variant = 2; reasons.push('目标减脂 → 燃脂循环'); }
    else if (goal === 'muscle') { variant = 1; reasons.push('目标增肌 → 核心与肩背塑形'); }
    else if (goal === 'shape') { variant = 0; reasons.push('目标塑形 → 全身激活'); }

    if (feel === 'tired') { variant = 3; reasons.push(ctxPending || '今天疲惫 → 换轻柔舒缓恢复'); }
    else if (feel === 'sore') { reasons.push('身体酸痛 → 避开同部位，偏恢复'); }

    if (feel !== 'tired' && feel !== 'sore') {
      if (minutes < 15) { variant = 0; reasons.push('时间短（' + minutes + ' 分钟）→ 全身激活优先'); }
      else if (minutes >= 30) { variant = 2; reasons.push('时间充裕 → 可选燃脂循环'); }
    }

    const groups = FOCUS_GROUPS[focus] || null;
    let pool = FITNESS_LIBRARY.filter(ex => {
      if (groups && !groups.includes(ex.group)) return false;
      if (quiet && NOISY_EXERCISES[ex.id]) return false;
      const need = EQUIPMENT_NEEDS[ex.id];
      if (need && need !== equipment) return false; // 需要器械的动作，但用户没选这个器械
      return true;
    });
    if (pool.length < 3) {
      // 动作不够时：先放宽部位偏好，但保留器械/静音限制（不能选了无器械却给哑铃动作）
      pool = FITNESS_LIBRARY.filter(ex => {
        if (quiet && NOISY_EXERCISES[ex.id]) return false;
        const need = EQUIPMENT_NEEDS[ex.id];
        if (need && need !== equipment) return false;
        return true;
      });
      if (pool.length < 3) pool = FITNESS_LIBRARY.filter(ex => !(quiet && NOISY_EXERCISES[ex.id]));
    }

    const count = Math.max(3, Math.min(8, Math.round(minutes / 3)));
    // 按肌群轮转挑选，避免连续全是同一个部位；肌群顺序按性别侧重排列
    const buckets = {};
    pool.forEach(ex => { (buckets[ex.group] = buckets[ex.group] || []).push(ex); });
    const preferredOrder = g === 'male' ? GROUP_ORDER_MALE : GROUP_ORDER_FEMALE;
    const groupNames = preferredOrder.filter(n => buckets[n]).concat(Object.keys(buckets).filter(n => !preferredOrder.includes(n)));
    const exercises = [];
    for (let round = 0; exercises.length < count && round < 10; round++) {
      let progressed = false;
      for (const g of groupNames) {
        if (buckets[g][round] && exercises.length < count) {
          exercises.push(buckets[g][round]);
          progressed = true;
        }
      }
      if (!progressed) break;
    }
    if (exercises.length < count) {
      for (const ex of pool) {
        if (exercises.length >= count) break;
        if (!exercises.includes(ex)) exercises.push(ex);
      }
    }
    // 用户点名了具体动作（如「平板支撑」「俯卧撑」）→ 直接把对应动作排到最前面
    const directEx = findFitnessExercisesFromNote(note).filter(ex => {
      if (quiet && NOISY_EXERCISES[ex.id]) return false;
      const need = EQUIPMENT_NEEDS[ex.id];
      if (need && need !== equipment) return false;
      return true;
    });
    if (directEx.length) {
      const rest = exercises.filter(e => !directEx.includes(e));
      exercises.length = 0;
      directEx.forEach(e => exercises.push(e));
      rest.forEach(e => { if (!exercises.includes(e) && exercises.length < Math.max(count, directEx.length)) exercises.push(e); });
      reasons.push('按你说的「' + note + '」→ 优先安排：' + directEx.map(e => e.name).join('、'));
    }

    if (equipment === 'none') reasons.push('无器械 → 只选徒手动作');
    else reasons.push('有' + (FITNESS_EQUIPMENTS.find(e => e.key === equipment) || {}).label + ' → 含器械动作');
    if (quiet) reasons.push('低噪音模式 → 已避开跳跃类动作');
    if (level === 'beginner') reasons.push('新手友好 → 优先低门槛动作');
    if (g === 'male') reasons.push('参考男性偏好，略微侧重胸背与力量（也可按自己喜好调整）');
    else reasons.push('参考女性偏好，略微侧重臀腿与核心（也可按自己喜好调整）');

    let plan = FITNESS_VARIANTS[variant % FITNESS_VARIANTS.length];
    if (variant === 3) {
      const gm = Math.min(minutes, 15);
      plan = { ...plan, name: `${gm} 分钟轻柔舒缓恢复`, minutes: gm, calories: Math.round(65 * gm / 12) };
    } else if (focus !== 'full' && focus !== 'recovery') {
      const fl = (FITNESS_FOCUSES.find(f => f.key === focus) || {}).label || '';
      plan = { ...plan, name: `${minutes} 分钟${fl}训练`, minutes };
    }
    return { variant: variant % FITNESS_VARIANTS.length, plan, exercises, reasons, minutes, gentle: variant === 3 };
  }

  /* ---------- 娱乐偏好与推荐 ---------- */
  const LEISURE_MOODS = [
    { key: 'relax', label: '想放松' },
    { key: 'charge', label: '想充电' },
    { key: 'bored', label: '无聊打发' },
    { key: 'anxious', label: '焦虑想静下来' },
  ];

  function buildLeisureRecommendation(prefs, state) {
    const p = prefs || {};
    const ctx = state ? ContextResolver(state) : null;
    let mood = p.mood || 'relax';
    const minutes = p.minutes || 30;
    const note = String(p.note || '').trim();
    const reasons = [];
    let direct = null;
    if (note) {
      mood = 'relax'; // 自由输入接管后不沿用之前选的心情
      direct = findLeisureFromNote(note);
      if (direct) {
        reasons.push('按你说的「' + note + '」→ 推荐「' + direct.name + '」');
      } else if (/焦虑|烦|静不下来|乱/.test(note)) { mood = 'anxious'; reasons.push('你想「' + note + '」→ 按静心放松推荐'); }
      else if (/无聊|没事|打发/.test(note)) { mood = 'bored'; reasons.push('你想「' + note + '」→ 按轻成就感推荐'); }
      else if (/学习|充电/.test(note)) { mood = 'charge'; reasons.push('你想「' + note + '」→ 按充电/内容类推荐'); }
      else if (/放松|休息|发呆/.test(note)) { mood = 'relax'; reasons.push('你想「' + note + '」→ 按放空放松推荐'); }
      else reasons.push('你的想法：' + note);
    }
    const scored = LEISURE_PICKS.map(pick => {
      let score = 0;
      const m = pick.mood || '';
      if (mood === 'relax' && (m.includes('安静') || m.includes('放空'))) score += 3;
      else if (mood === 'charge' && (m.includes('充电') || m.includes('播客'))) score += 3;
      else if (mood === 'bored' && m.includes('轻成就感')) score += 3;
      else if (mood === 'anxious' && (m.includes('放空') || m.includes('助眠'))) score += 3;
      else score += 1;
      if (pick.minutes <= minutes) score += 2;
      else if (pick.minutes <= minutes + 10) score += 1;
      if (ctx) {
        const outdoor = /散步|户外|公园|露营|野餐|城市漫步|菜市场|拍照|逛展|博物馆|演出|音乐节|爬山|徒步/.test((pick.name || '') + ' ' + (pick.mood || ''));
        if (ctx.rainy || ctx.cold) { if (outdoor) score -= 4; }
        if (ctx.sleepLow || ctx.periodSevere) {
          if (/休息|放空|舒缓|安静|助眠|治愈|轻成就感/.test(pick.mood || '')) score += 4;
          if (/户外|社交|刺激|畅快|沉浸/.test(pick.mood || '')) score -= 3;
        }
        if (!ctx.workoutDone && /散步|拉伸|轻运动/.test(pick.name || '')) score += 2;
      }
      return { ...pick, score };
    });
    scored.sort((a, b) => b.score - a.score);
    let pick;
    if (direct) {
      const idx = scored.findIndex(s => s.name === direct.name);
      if (idx >= 0) pick = scored.splice(idx, 1)[0];
      else pick = { ...direct, score: 999 };
      scored.unshift(pick);
    } else {
      pick = scored[0];
      const moodLabel = (LEISURE_MOODS.find(m => m.key === mood) || {}).label || '放松';
      reasons.push('按「' + moodLabel + '」+ 可用 ' + minutes + ' 分钟 → 推荐 ' + pick.name);
    }
    if (pick.minutes > minutes) reasons.push('推荐项目需 ' + pick.minutes + ' 分钟，可缩短进行');
    if (ctx) {
      if (ctx.sleepLow) reasons.push(`昨晚仅睡 ${ctx.sleepHours}h → 今天优先低耗放松，别排太满`);
      if (ctx.periodSevere) reasons.push(`生理期第 ${ctx.cycleDay} 天${ctx.pain >= 6 ? ' · 痛经 ' + ctx.pain + '/10' : ''} → 优先室内安静/温热放松`);
      if (ctx.rainy || ctx.cold) reasons.push((ctx.rainy ? '今天有雨' : '今天降温') + ' → 优先室内活动');
      if (!ctx.workoutDone && pick && /散步|拉伸|轻运动/.test(pick.name || '')) reasons.push('今天还没运动 → 用轻活动顺便动一动');
    }
    reasons.push('预期感受：' + (pick.mood || ''));
    return { pick, reasons };
  }
  function findLeisureFromNote(note) {
    return matchLibraryNote(note, LEISURE_PICKS)[0] || null;
  }

  /* ---------- 运动偏好与推荐 ---------- */
  const SPORT_LIBRARY = [
    { id: 'run', name: '跑步', type: '有氧', kcal: 10, outdoor: true, min: 30, tips: '前脚掌或全掌落地，配速以能说话为准', keys: ['跑步', '晨跑', '夜跑', '慢跑', '长跑', '马拉松'] },
    { id: 'walk', name: '快走', type: '有氧', kcal: 5, outdoor: true, min: 30, tips: '摆臂带动节奏，步子放大一点', keys: ['快走', '健走', '步行'] },
    { id: 'stroll', name: '散步', type: '有氧', kcal: 3, outdoor: true, min: 30, tips: '放慢脚步，放松身心', keys: ['散步', '遛弯'] },
    { id: 'cycle', name: '骑行', type: '有氧', kcal: 8, outdoor: true, min: 40, tips: '坐垫调到腿微曲，注意安全', keys: ['骑行', '骑车', '单车', '自行车', '公路车'] },
    { id: 'swim', name: '游泳', type: '有氧', kcal: 12, outdoor: false, min: 40, tips: '循序渐进，注意换气节奏', keys: ['游泳', '泳池', '蛙泳', '自由泳'] },
    { id: 'jump_rope', name: '跳绳', type: '有氧', kcal: 12, outdoor: false, min: 15, tips: '前脚掌落地，手腕发力甩绳', keys: ['跳绳'] },
    { id: 'stairs', name: '爬楼梯', type: '有氧', kcal: 9, outdoor: false, min: 15, tips: '上楼用力、下楼护膝，量力而行', keys: ['爬楼梯', '爬楼', '登楼'] },
    { id: 'rowing', name: '划船机', type: '有氧', kcal: 8, outdoor: false, min: 20, tips: '腿→髋→手臂依次发力，回程相反', keys: ['划船机', '划船'] },
    { id: 'elliptical', name: '椭圆机', type: '有氧', kcal: 7, outdoor: false, min: 20, tips: '膝盖别锁死，匀速踩踏', keys: ['椭圆机'] },
    { id: 'aerobics', name: '健身操', type: '有氧', kcal: 7, outdoor: false, min: 30, tips: '跟节奏做，注意落地缓冲', keys: ['健身操', '有氧操', '跳操', '帕梅拉', '有氧运动'] },
    { id: 'dance', name: '跳舞', type: '有氧', kcal: 7, outdoor: false, min: 30, tips: '先热身关节，跟着音乐放松跳', keys: ['跳舞', '舞蹈', '街舞', '爵士舞', '广场舞'] },
    { id: 'boxing', name: '拳击有氧', type: '有氧', kcal: 9, outdoor: false, min: 30, tips: '出拳吐气、收拳护脸，手腕缠好', keys: ['拳击', '搏击', '打拳', '空击'] },
    { id: 'badminton', name: '羽毛球', type: '球类', kcal: 9, outdoor: false, min: 45, tips: '充分热身，注意步伐移动', keys: ['羽毛球'] },
    { id: 'basketball', name: '篮球', type: '球类', kcal: 10, outdoor: true, min: 60, tips: '护好脚踝，量力而行', keys: ['篮球'] },
    { id: 'football', name: '足球', type: '球类', kcal: 10, outdoor: true, min: 60, tips: '充分热身，注意对抗安全', keys: ['足球', '踢球'] },
    { id: 'volleyball', name: '排球', type: '球类', kcal: 6, outdoor: true, min: 45, tips: '注重落地缓冲，保护手腕', keys: ['排球'] },
    { id: 'tennis', name: '网球', type: '球类', kcal: 8, outdoor: true, min: 60, tips: '先热身肩肘，注意转体发力', keys: ['网球'] },
    { id: 'table_tennis', name: '乒乓球', type: '球类', kcal: 6, outdoor: false, min: 30, tips: '以腰带动，别只用手腕', keys: ['乒乓球'] },
    { id: 'frisbee', name: '飞盘', type: '球类', kcal: 6, outdoor: true, min: 45, tips: '跑动前充分热身，注意场地安全', keys: ['飞盘'] },
    { id: 'strength', name: '力量训练', type: '力量', kcal: 6, outdoor: false, min: 30, tips: '动作标准优先，循序渐进加重量', keys: ['力量训练', '力量', '撸铁', '哑铃', '器械'] },
    { id: 'rock_climb', name: '攀岩', type: '力量', kcal: 8, outdoor: false, min: 60, tips: '先热身手指与肩，量力选难度，注意保护', keys: ['攀岩', '抱石'] },
    { id: 'yoga', name: '瑜伽', type: '柔韧', kcal: 4, outdoor: false, min: 30, tips: '配合呼吸，不硬拉不硬压', keys: ['瑜伽'] },
    { id: 'pilates', name: '普拉提', type: '柔韧', kcal: 4, outdoor: false, min: 30, tips: '核心收紧，动作慢而稳', keys: ['普拉提'] },
    { id: 'taichi', name: '太极', type: '柔韧', kcal: 3, outdoor: true, min: 30, tips: '动作缓慢，重心稳', keys: ['太极', '八段锦'] },
    { id: 'stretch', name: '拉伸放松', type: '柔韧', kcal: 2, outdoor: false, min: 15, tips: '每个部位 20-30 秒，别弹震', keys: ['拉伸', '放松操', '伸懒腰'] },
    { id: 'hiking', name: '爬山/徒步', type: '有氧', kcal: 9, outdoor: true, min: 90, tips: '带够水，量力而行', keys: ['爬山', '徒步', '登山', '远足'] },
    { id: 'skateboard', name: '滑板', type: '有氧', kcal: 6, outdoor: true, min: 30, tips: '佩戴护具，选平整场地', keys: ['滑板', '长板'] },
    { id: 'roller', name: '轮滑', type: '有氧', kcal: 6, outdoor: true, min: 30, tips: '戴好头盔护膝，先练刹车', keys: ['轮滑', '溜冰', '滑轮'] },
    { id: 'bowling', name: '保龄球', type: '球类', kcal: 4, outdoor: false, min: 45, tips: '先热身手腕，出手保持平稳', keys: ['保龄球'] },
    { id: 'billiards', name: '台球', type: '球类', kcal: 3, outdoor: false, min: 45, tips: '架杆要稳，出杆匀速', keys: ['台球', '桌球'] },
    { id: 'taekwondo', name: '跆拳道', type: '力量', kcal: 9, outdoor: false, min: 45, tips: '充分热身，动作循序渐进攻', keys: ['跆拳道', '空手道', '柔道'] },
    { id: 'martial_arts', name: '武术', type: '力量', kcal: 6, outdoor: false, min: 30, tips: '马步站稳，动作舒展到位', keys: ['武术', '功夫', '咏春', '少林'] },
    { id: 'trampoline', name: '蹦床', type: '有氧', kcal: 9, outdoor: false, min: 20, tips: '小幅度起跳，落地屈膝缓冲', keys: ['蹦床'] },
    { id: 'archery', name: '射箭', type: '力量', kcal: 4, outdoor: false, min: 45, tips: '站姿放松，拉弓时背肌发力', keys: ['射箭', '弓箭'] },
    { id: 'baseball', name: '棒球/垒球', type: '球类', kcal: 7, outdoor: true, min: 60, tips: '投掷前活动肩肘，注意戴手套', keys: ['棒球', '垒球'] },
    { id: 'paddling', name: '皮划艇 / 桨板', type: '有氧', kcal: 8, outdoor: true, min: 60, tips: '穿好救生衣，核心发力划桨', keys: ['皮划艇', '桨板', '划艇'] },
    { id: 'shuttlecock', name: '踢毽子', type: '有氧', kcal: 5, outdoor: true, min: 20, tips: '膝踝放松，脚内侧轻踢', keys: ['毽子', '踢毽子'] },
    { id: 'golf', name: '高尔夫', type: '球类', kcal: 5, outdoor: true, min: 90, tips: '转体发力，注意肩背热身', keys: ['高尔夫'] },
    { id: 'zumba', name: '尊巴', type: '有氧', kcal: 8, outdoor: false, min: 30, tips: '跟着音乐节奏动，先热身膝盖和腰', keys: ['尊巴', 'zumba'] },
    { id: 'hiit', name: 'HIIT 高强度间歇', type: '有氧', kcal: 11, outdoor: false, min: 20, tips: '全力与休息交替，量力选择动作，注意落地缓冲', keys: ['HIIT', '高强度间歇', '间歇训练'] },
    { id: 'hula_hoop', name: '转呼啦圈', type: '有氧', kcal: 6, outdoor: false, min: 20, tips: '腰腹发力带动，不要用蛮力扭腰', keys: ['呼啦圈'] },
    { id: 'core_training', name: '核心训练', type: '力量', kcal: 5, outdoor: false, min: 20, tips: '平板支撑、卷腹、死虫任选，下背注意贴地', keys: ['核心训练', '练腹肌', '腹肌训练', '马甲线'] },
    { id: 'foam_rolling', name: '泡沫轴放松', type: '柔韧', kcal: 2, outdoor: false, min: 15, tips: '缓慢滚动酸痛点，每处停留 20 秒', keys: ['泡沫轴', '筋膜放松', '滚轴'] },
    { id: 'ice_skating', name: '滑冰', type: '有氧', kcal: 7, outdoor: false, min: 45, tips: '戴好护具，先学会摔和站', keys: ['滑冰', '溜冰场', '冰刀'] },
    { id: 'skiing', name: '滑雪', type: '有氧', kcal: 8, outdoor: true, min: 120, tips: '戴好头盔雪镜，量力选道，注意保暖', keys: ['滑雪'] },
    { id: 'surfing', name: '冲浪', type: '有氧', kcal: 7, outdoor: true, min: 60, tips: '先练起乘，注意海浪和离岸流', keys: ['冲浪'] },
    { id: 'rugby', name: '橄榄球', type: '球类', kcal: 11, outdoor: true, min: 60, tips: '充分热身，戴好护具，注意对抗安全', keys: ['橄榄球'] },
    { id: 'taekwondo2', name: '跳绳竞速', type: '有氧', kcal: 13, outdoor: false, min: 10, tips: '前脚掌落地，手脚协调，量力分组', keys: ['竞速跳绳', '花样跳绳'] },
  ];
  const SPORT_TYPES = [
    { key: '全部', label: '全部' },
    { key: '有氧', label: '有氧' },
    { key: '球类', label: '球类' },
    { key: '力量', label: '力量' },
    { key: '柔韧', label: '柔韧' },
  ];

  // 从用户自由输入里识别具体运动项目（统一匹配器）
  function findSportFromNote(note) {
    return matchLibraryNote(note, SPORT_LIBRARY)[0] || null;
  }
  const SPORT_VENUES = [
    { key: '不限', label: '不限' },
    { key: '室内', label: '室内' },
    { key: '室外', label: '室外' },
  ];
  const SPORT_FEELS = [
    { key: 'normal', label: '正常' },
    { key: 'tired', label: '疲惫' },
    { key: 'sore', label: '酸痛' },
  ];

  function buildSportRecommendation(prefs, weather, gender, state) {
    const p = prefs || {};
    const ctx = state ? ContextResolver(state) : null;
    const w = weather || {};
    const g = gender === 'male' ? 'male' : 'female';
    const rainy = (w.condition || '').includes('雨') || (w.precip || 0) >= 40;
    let type = p.type || '全部';
    let venue = p.venue || '不限';
    const minutes = p.minutes || 30;
    let feel = p.feel || 'normal';
    const note = String(p.note || '').trim();
    const reasons = [];

    // 自由输入 → 先看用户有没有点名具体运动，再按关键词理解；并放弃之前点选的内置选项
    let boostHigh = false, boostGentle = false, wantIndoor = false;
    let direct = null;
    if (note) {
      type = '全部'; venue = '不限'; feel = 'normal';
      direct = findSportFromNote(note);
      if (direct) {
        reasons.push('按你说的「' + note + '」→ 推荐「' + direct.name + '」');
      } else {
        if (/减[肥脂]|瘦|燃脂|暴汗|出汗|提高心肺|体能/.test(note)) { boostHigh = true; reasons.push('你想「' + note + '」→ 优先选消耗更高的运动'); }
        if (/放松|舒缓|静|缓解|拉伸|不累|轻松/.test(note)) { boostGentle = true; reasons.push('你想「' + note + '」→ 以放松、低强度为主'); }
        if (/在家|室内|场地小|家里/.test(note)) { wantIndoor = true; reasons.push('你在家/室内 → 优先无场地要求的运动'); }
        if (/室外|户外|出去|公园/.test(note)) { venue = '室外'; reasons.push('你想去室外运动'); }
        if (/累|疲惫/.test(note)) { feel = 'tired'; reasons.push('今天有点累 → 选温和一点的'); }
      }
      if (!direct && !/减[肥脂]|瘦|燃脂|出汗|心肺|体能|放松|舒缓|静|缓解|拉伸|不累|轻松|在家|室内|场地小|家里|室外|户外|出去|公园|累|疲惫/.test(note)) {
        reasons.push('你的想法：' + note + '（已纳入考虑）');
      }
    }

    let pool = SPORT_LIBRARY.filter(s => {
      if (type !== '全部' && s.type !== type) return false;
      if (venue === '室内' && s.outdoor) return false;
      if (venue === '室外' && !s.outdoor) return false;
      if (rainy && s.outdoor) return false;
      if (wantIndoor && s.outdoor) return false;
      return true;
    });
    if (!pool.length) pool = SPORT_LIBRARY.filter(s => !(rainy && s.outdoor) && !(wantIndoor && s.outdoor));

    const softCtx = !!(ctx && (ctx.periodEarly || ctx.periodSevere || ctx.sleepLow));
    if (ctx) {
      if (ctx.periodEarly || ctx.periodSevere) reasons.push(`生理期第 ${ctx.cycleDay} 天${ctx.pain >= 6 ? ' · 痛经 ' + ctx.pain + '/10' : ''} → 优先室内舒缓/散步，避免跳跃与高强度`);
      else if (ctx.sleepLow) reasons.push(`昨晚仅睡 ${ctx.sleepHours}h → 今天优先低强度运动`);
      if (ctx.rainy) reasons.push('今天有雨 → 优先室内运动');
      if (ctx.cold) reasons.push('降温 → 户外运动注意保暖或改室内');
      if (!ctx.workoutDone) reasons.push('今天还没运动 → 轻活动（散步/拉伸）更容易开始');
    }
    const scored = pool.map(s => {
      let score = 0;
      if (softCtx) {
        if (s.kcal > 7) score -= 8;
        if (s.outdoor) score -= 2;
        if (/散步|拉伸|瑜伽|太极|快走/.test(s.name)) score += 5;
      }
      if (ctx && ctx.rainy && s.outdoor) score -= 5;
      if (ctx && !ctx.workoutDone && s.kcal <= 5) score += 1;
      if (s.min <= minutes) score += 2;
      else if (s.min <= minutes + 20) score += 1;
      if (feel === 'tired' && s.kcal <= 6) score += 2;
      else if (feel === 'sore' && s.kcal <= 5) score += 2;
      else if (feel === 'normal' && s.kcal >= 8) score += 1;
      if (boostHigh) score += s.kcal;        // 想暴汗/减肥 → 按消耗强度排序
      if (boostGentle) score += (12 - s.kcal); // 想轻松 → 按低强度排序
      // 性别只是轻微参考：女性略微偏向柔韧/体态，男性略微偏向球类/高强度，不盖过其他条件
      if (g === 'female') {
        if (s.type === '柔韧') score += 1.5;
        else if (['walk', 'swim'].includes(s.id)) score += 0.5;
      } else {
        if (s.type === '球类' || s.kcal >= 9) score += 1;
        else if (s.kcal >= 8) score += 0.5;
      }
      return { ...s, score };
    });
    scored.sort((a, b) => b.score - a.score);
    let pick;
    if (direct) {
      // 用户点名的运动直接置顶（哪怕天气/时长条件不理想也先按用户说的来）
      const idx = scored.findIndex(s => s.id === direct.id);
      if (idx >= 0) pick = scored.splice(idx, 1)[0];
      else pick = { ...direct, score: 9999 };
      scored.unshift(pick);
      if (rainy && direct.outdoor) reasons.push('今天可能有雨，户外运动注意天气或改室内');
    } else {
      pick = scored[0];
    }

    if (!direct) {
      if (rainy) reasons.push('今天可能有雨 → 优先室内运动');
      if (type !== '全部') reasons.push('你偏好「' + type + '」类运动');
      if (venue !== '不限') reasons.push('场地偏好：' + venue);
      if (feel === 'tired') reasons.push('今天有点疲惫 → 选温和一点的');
      else if (feel === 'sore') reasons.push('身体有酸痛 → 以放松为主');
      if (g === 'male') reasons.push('参考男性偏好，略微偏向球类/较高强度（不是必须，可随时换）');
      else reasons.push('参考女性偏好，略微偏向柔韧/轻有氧（不是必须，可随时换）');
    }
    const kcalFactor = g === 'male' ? 1 : 0.9; // 女性单位时间热量消耗估算略低
    const estKcal = Math.round(pick.kcal * Math.max(1, minutes / pick.min) * kcalFactor);
    reasons.push('推荐「' + pick.name + '」约 ' + pick.min + ' 分钟 · 约 ' + estKcal + ' 千卡');
    reasons.push('要点：' + pick.tips);

    return { pick, list: scored.slice(0, 4), reasons, rainy, minutes, note };
  }

  function buildTaskBrief(tasks) {
    const pending = tasks.filter(t => !t.done);
    const sorted = [...pending].sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.dueAt && b.dueAt) return new Date(a.dueAt) - new Date(b.dueAt);
      if (a.dueAt) return -1;
      if (b.dueAt) return 1;
      return 0;
    });
    const overload = pending.length > 4;
    const mustDo = sorted.slice(0, 3);
    const headline = pending.length === 0
      ? '今天待办已经全部清空'
      : overload
        ? '事情偏多，优先保住最紧要的 3 件'
        : pending.length === 1
          ? '今天只有 1 件事，做完就轻松了'
          : `共 ${pending.length} 件待办，按优先级推进`;
    return { pending, mustDo, overload, headline };
  }

  function buildSleepPlan(sleepState, state) {
    const today = todayKey();
    const log = sleepState.logs[today] || null;
    const target = sleepState.targetHours || 8;
    const wakeMins = timeToMinutes(sleepState.wakeTime || '07:15') || 435;
    const userBed = timeToMinutes(sleepState.bedTime);
    const hasPlan = userBed != null;
    let recMins = hasPlan ? userBed : wakeMins - Math.round(target * 60);
    let advancedMinutes = 0;
    let napNote = null;

    if (log && log.hours < target - 0.5) {
      const deficit = target - log.hours;
      const veryShort = log.hours < 6;
      napNote = veryShort
        ? '昨晚仅睡 ' + log.hours + 'h：中午补觉 20 分钟（不超过 30 分钟）'
        : (deficit >= 1.5 ? '昨晚欠睡较多，中午建议补眠 20 分钟' : '可午休 15 分钟恢复精力');
      if (veryShort) {
        advancedMinutes = log.hours <= 5 ? 60 : 45;
        recMins -= advancedMinutes;
      } else if (!hasPlan) {
        advancedMinutes = deficit >= 1.5 ? 45 : 30;
        recMins -= advancedMinutes;
      }
    }
    // 生理期第1~2天/痛经≥6：今晚提前 30~45 分钟上床（与睡眠不足取较大提前量）
    if (state && state.period) {
      try {
        const pctx = ContextResolver(state);
        if (pctx.periodEarly || pctx.periodSevere) {
          const pAdv = pctx.pain >= 6 ? 45 : 30;
          if (pAdv > advancedMinutes) {
            recMins -= (pAdv - advancedMinutes);
            advancedMinutes = pAdv;
            napNote = (napNote ? napNote + '；' : '') + '经期不适：今晚提前 ' + pAdv + ' 分钟上床，注意保暖与热敷';
          }
        }
      } catch (_) {}
    }
    const bedTime = minutesToTime(recMins);
    const wakeTime = minutesToTime(wakeMins);
    const blockStart = minutesToTime(recMins - 45);
    const plannedMinutes = ((wakeMins - recMins) % 1440 + 1440) % 1440;
    const plannedHours = Math.round(plannedMinutes / 6) / 10;
    const ritual = SLEEP_RITUALS[(sleepState.variant || 0) % SLEEP_RITUALS.length];
    return { log, target, bedTime, wakeTime, plannedHours, blockStart, advancedMinutes, napNote, ritual };
  }

  /* ---------- 屏幕亮灭自动睡眠分析（以浏览器可见性推断手机屏幕亮/灭） ---------- */
  const SCREEN_SLEEP_RULES = {
    nightStartHour: 20,   // 20:00–次日 05:59 视作夜间
    nightEndHour: 6,
    napStartHour: 11,     // 11:00–15:59 视作午间小睡
    napEndHour: 16,
    nightConfirmMin: 60,  // 夜间持续熄屏满 60 分钟 → 确认入睡（前面熄屏时间计入睡眠）
    napConfirmMin: 20,    // 午间持续熄屏满 20 分钟 → 确认小睡
    shortLightSec: 60,    // 中途亮屏 ≤ 1 分钟 → 仍算在睡眠里
    intermittentCount: 3, // 15 分钟内断续亮屏 ≥ 3 次 → 算中断醒来
    intermittentWindowMin: 15,
  };

  function _hhmmOfTs(ts) {
    const d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function analyzeScreenSleep(events, nowTs) {
    const evs = (events || [])
      .filter(e => e && typeof e.ts === 'number' && (e.state === 'on' || e.state === 'off'))
      .slice()
      .sort((a, b) => a.ts - b.ts);
    if (!evs.length) return [];
    const now = typeof nowTs === 'number' ? nowTs : Date.now();
    // 切成一段段「亮 / 灭」区间；最后一段持续到 now
    const intervals = [];
    for (let i = 0; i < evs.length; i++) {
      const start = evs[i].ts;
      const end = i + 1 < evs.length ? evs[i + 1].ts : now;
      if (end <= start) continue;
      intervals.push({ state: evs[i].state, start, end });
    }
    const R = SCREEN_SLEEP_RULES;
    const sessions = [];
    let i = 0;
    while (i < intervals.length) {
      const cur = intervals[i];
      if (cur.state !== 'off') { i++; continue; }
      const startHour = new Date(cur.start).getHours();
      const isNight = startHour >= R.nightStartHour || startHour < R.nightEndHour;
      const isNap = startHour >= R.napStartHour && startHour < R.napEndHour;
      if (!isNight && !isNap) { i++; continue; }
      const confirmMs = (isNight ? R.nightConfirmMin : R.napConfirmMin) * 60000;

      let j = i;
      let segStart = cur.start;
      let segEnd = cur.end;
      let shortLightStarts = [];
      let interrupted = false;
      let ongoing = false;
      while (j + 1 < intervals.length) {
        const next = intervals[j + 1];
        if (next.state === 'on') {
          const dur = next.end - next.start;
          if (dur <= R.shortLightSec * 1000) {
            // 亮屏不超过 1 分钟 → 视为睡眠中的偶然亮屏，不计醒来
            shortLightStarts.push(next.start);
            const recent = shortLightStarts.filter(t => next.start - t <= R.intermittentWindowMin * 60000);
            if (recent.length >= R.intermittentCount) {
              // 断断续续亮屏 → 从第一次亮屏起算醒来，睡眠中断
              segEnd = recent[0];
              interrupted = true;
              j = j + 1;
              break;
            }
            const after = intervals[j + 2];
            if (after && after.state === 'off') {
              // 继续睡
              segEnd = after.end;
              j = j + 2;
              continue;
            }
            // 后续没有再熄屏 → 这次亮屏就是醒来
            segEnd = next.start;
            const wakeHour = new Date(next.start).getHours();
            const stillWindow = isNight ? (wakeHour >= R.nightStartHour || wakeHour < R.nightEndHour) : (wakeHour >= R.napStartHour && wakeHour < R.napEndHour);
            if (stillWindow) interrupted = true;
            j = j + 1;
            break;
          } else {
            // 亮屏超过 1 分钟 → 算醒来
            segEnd = next.start;
            const wakeHour = new Date(next.start).getHours();
            const stillWindow = isNight ? (wakeHour >= R.nightStartHour || wakeHour < R.nightEndHour) : (wakeHour >= R.napStartHour && wakeHour < R.napEndHour);
            if (stillWindow) interrupted = true;
            j = j + 1;
            break;
          }
        }
        j++;
      }
      if (!intervals[j + 1] && intervals[j] && intervals[j].state === 'off' && j === intervals.length - 1) ongoing = true;
      const duration = segEnd - segStart;
      if (duration >= confirmMs) {
        const dateKey = isNight ? todayKey(new Date(segEnd)) : todayKey(new Date(segStart));
        sessions.push({
          kind: isNight ? 'night' : 'nap',
          date: dateKey,
          start: segStart,
          end: segEnd,
          startText: _hhmmOfTs(segStart),
          endText: _hhmmOfTs(segEnd),
          minutes: Math.round(duration / 60000),
          hours: Math.round(duration / 360000) / 10,
          interrupted,
          ongoing,
          shortLights: shortLightStarts.length,
        });
      }
      i = j > i ? j : i + 1;
    }
    return sessions;
  }

  // 把屏幕监测得到的睡眠写回睡眠日志（每天实际睡眠 = 夜间 + 午睡）
  function syncScreenSleep(state, sessions) {
    if (!state.sleep) state.sleep = {};
    if (!state.sleep.logs) state.sleep.logs = {};
    const logs = state.sleep.logs;
    const byDate = {};
    (sessions || []).forEach(s => {
      const g = byDate[s.date] = byDate[s.date] || { night: [], nap: [] };
      g[s.kind].push(s);
    });
    Object.keys(byDate).forEach(date => {
      const g = byDate[date];
      const nightMin = g.night.reduce((a, s) => a + s.minutes, 0);
      const napMin = g.nap.reduce((a, s) => a + s.minutes, 0);
      const totalMin = nightMin + napMin;
      const prev = logs[date] || {};
      const first = g.night[0] || g.nap[0];
      const lastNight = g.night.length ? g.night[g.night.length - 1] : null;
      logs[date] = Object.assign({}, prev, {
        hours: Math.round(totalMin / 6) / 10, // 保留 1 位小数
        bedTime: first ? _hhmmOfTs(first.start) : (prev.bedTime || '23:30'),
        wakeTime: lastNight ? _hhmmOfTs(lastNight.end) : (prev.wakeTime || '07:15'),
        napMinutes: napMin,
        source: 'screen',
        nightMinutes: nightMin,
        sessionCount: g.night.length + g.nap.length,
        interruptedCount: g.night.concat(g.nap).filter(s => s.interrupted).length,
        shortLightCount: g.night.concat(g.nap).reduce((a, s) => a + (s.shortLights || 0), 0),
      });
    });
  }

  function buildPeriodPlan(periodState) {
    if (!periodState.lastStartDate) {
      return { hasData: false, cycleDay: null, phaseLabel: '未记录', headline: '记录上次经期开始日后，生成周期相位与护理建议', actions: [] };
    }
    const start = new Date(periodState.lastStartDate + 'T00:00:00');
    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.floor((todayMidnight - start) / 86400000);
    const len = periodState.cycleLength || 28;
    const cycleDay = ((diffDays % len) + len) % len + 1;
    const daysUntilNext = len - cycleDay + 1;

    let phaseLabel = '卵泡期';
    let headline = `距离下次预计还有 ${daysUntilNext} 天，状态平稳`;
    let actions = ['正常强度训练', '均衡补铁蛋白'];
    if (cycleDay <= 5) {
      phaseLabel = '经期';
      headline = '注意下腹保暖，避免冰饮与高强度跳跃';
      actions = ['热敷小腹', '12 分钟轻柔舒缓'];
    } else if (cycleDay >= 12 && cycleDay <= 16) {
      phaseLabel = '排卵期';
      headline = '精力与代谢处于峰值，适合专注与中高强度运动';
      actions = ['保持饮水', '记录体温/体感'];
    } else if (cycleDay > len - 6) {
      phaseLabel = '黄体后期';
      headline = `预计 ${daysUntilNext} 天后进入经期，提前减少熬夜与高盐饮食`;
      actions = ['减少咖啡因', '提早半小时休息'];
    }
    return { hasData: true, cycleDay, daysUntilNext, phaseLabel, headline, actions };
  }

  const STYLE_OPTIONS = [
    { key: 'casual', label: '休闲' },
    { key: 'commute', label: '通勤' },
    { key: 'formal', label: '正式' },
  ];

  function buildWardrobePlan(state) {
    const items = state.wardrobe.items || [];
    const w = state.weather;
    const prefs = state.wardrobe.prefs || { style: 'casual' };
    const note = String(prefs.note || '').trim();
    const noteMode = !!note; // 用户自行输入 → 放弃内置风格选项，完全按输入定制
    // 意图理解：先解析用户需求，再据此定制方案
    let style = prefs.style || 'casual';
    let noteStyleHit = false;
    let preferDark = false, preferWarm = false, preferCool = false, wantColor = '';
    let wantCatWord = '';
    if (noteMode) {
      if (/面试|正式|上班|商务|开会|见客户|答辩/.test(note)) { style = 'formal'; noteStyleHit = true; }
      else if (/通勤|上课/.test(note)) { style = 'commute'; noteStyleHit = true; }
      else if (/运动|健身|跑步|休闲|约会|逛街|甜美|温柔|可爱/.test(note)) { style = 'casual'; noteStyleHit = true; }
      if (!noteStyleHit) style = ''; // 输入没有指定风格 → 不套用任何内置风格（也不沿用之前点的）
      if (/显瘦|遮肉|苗条|显胖|藏肉|修身/.test(note)) preferDark = true;
      if (/冷|保暖|怕冷|降温/.test(note)) preferWarm = true;
      if (/凉快|清爽|夏天|热|透气/.test(note)) preferCool = true;
      const cm = note.match(/(黑|藏蓝|藏青|深蓝|白|灰|蓝|绿|红|粉|紫|黄|棕|咖|米)/);
      if (cm) wantColor = cm[1];
      const catMatch = note.match(/(卫衣|衬衫|T恤|t恤|针织|毛衣|开衫|夹克|风衣|羽绒服|外套|牛仔裤|休闲裤|长裤|短裤|半身裙|连衣裙|裙子|裤|鞋|靴)/);
      if (catMatch) wantCatWord = catMatch[1];
    }
    const styleLabel = noteMode
      ? (noteStyleHit ? (style === 'commute' ? '通勤' : style === 'formal' ? '正式' : '休闲') : '个性定制')
      : (style === 'commute' ? '通勤' : style === 'formal' ? '正式' : '休闲');
    const feelsLike = (w.temperature || 20) - ((w.windDay || 0) >= 20 ? 3 : 1);
    const rainy = (w.condition || '').includes('雨') || (w.precip || 0) >= 40;
    let needOuter = feelsLike < 23;
    let targetWarmth = feelsLike >= 25 ? 1 : feelsLike >= 20 ? 2 : feelsLike >= 14 ? 3 : 4;
    if (preferWarm) { needOuter = true; targetWarmth = Math.max(targetWarmth, 4); }
    if (preferCool) targetWarmth = Math.min(targetWarmth, 2);
    if (wantCatWord && /外套|夹克|风衣|羽绒|开衫|卫衣|毛衣|针织/.test(wantCatWord)) needOuter = true;

    const luminance = (hex) => {
      const h = String(hex || '').replace('#', '');
      if (h.length !== 6) return 0.5;
      const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255; // 0=黑 1=白
    };

    const pickByCat = (cat, offset = 0) => {
      const list = items.filter(i => i.category === cat);
      if (!list.length) return null;
      const styled = style ? list.filter(i => i.style === style) : [];
      let base = styled.length ? styled : list;
      if (wantColor) {
        const colored = base.filter(i => (i.color || '').includes(wantColor));
        if (colored.length) base = colored;
      }
      if (wantCatWord) {
        const named = base.filter(i => i.name.includes(wantCatWord) || (wantCatWord === 'T恤' && /T/i.test(i.name)) || (wantCatWord === 't恤' && /T/i.test(i.name)));
        if (named.length) base = named;
      }
      const sorted = [...base].sort((a, b) => {
        if (preferDark) return luminance(a.colorHex) - luminance(b.colorHex); // 深色优先
        if (preferWarm) return b.warmth - a.warmth; // 保暖优先
        if (preferCool) return a.warmth - b.warmth; // 轻薄优先
        return Math.abs(a.warmth - targetWarmth) - Math.abs(b.warmth - targetWarmth);
      });
      return sorted[offset % sorted.length];
    };

    const v = state.wardrobe.variant || 0;
    const pieces = [];
    const top = pickByCat('top', v);
    const bottom = pickByCat('bottom', v);
    const outer = needOuter ? pickByCat('outer', v) : null;
    const shoes = pickByCat('shoes', v);
    if (top) pieces.push(top);
    if (outer) pieces.push(outer);
    if (bottom) pieces.push(bottom);
    if (shoes) pieces.push(shoes);

    const intentParts = [];
    if (preferDark) intentParts.push('优先深色显瘦款');
    if (preferWarm) intentParts.push('加厚保暖');
    if (preferCool) intentParts.push('选轻薄透气');
    if (wantColor) intentParts.push('偏好' + wantColor + '色系');
    if (wantCatWord) intentParts.push('优先' + wantCatWord);
    const baseReason = noteMode
      ? `按你的要求「${note}」定制` + (noteStyleHit ? `（${styleLabel}风格）` : '') + ` · 体感约 ${feelsLike}°C${rainy ? ' · 有雨' : ''}` + (feelsLike < 23 ? '，适合「内搭 + 轻外搭」方便穿脱' : '，透气单穿最舒适')
      : `按「${styleLabel}」风格 · 体感约 ${feelsLike}°C${rainy ? ' · 有雨' : ''}` + (feelsLike < 23 ? '，适合「内搭 + 轻外搭」方便穿脱' : '，透气单穿最舒适');
    const reason = baseReason + (intentParts.length ? '。已' + intentParts.join('、') : '');
    return { feelsLike, rainy, pieces, reason, style, styleLabel, noteMode };
  }

  function buildWorkPlan(workState) {
    const now = new Date();
    const weekday = now.getDay() === 0 ? 7 : now.getDay();
    const starts = workState.periodStarts || [];
    const duration = workState.periodMinutes || 45;
    const todaySlots = (workState.slots || [])
      .filter(s => s.weekday === weekday && courseOccursInWeek(s.weeks, workState.weekNumber))
      .sort((a, b) => a.startPeriod - b.startPeriod)
      .map(s => {
        const startStr = starts[s.startPeriod - 1] || '08:00';
        const endStart = starts[s.endPeriod - 1] || startStr;
        const endStr = minutesToTime((timeToMinutes(endStart) || 480) + duration);
        return { ...s, startStr, endStr };
      });
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const next = todaySlots.find(s => (timeToMinutes(s.startStr) || 0) + duration > nowMins) || null;
    return {
      weekNumber: workState.weekNumber || 1,
      todaySlots,
      next,
      headline: todaySlots.length === 0
        ? `第 ${workState.weekNumber} 周 · 今天没课，可自由安排专注块`
        : next
          ? `第 ${workState.weekNumber} 周 · 今天 ${todaySlots.length} 节，下一节 ${next.startStr} ${next.name}${next.location ? '（' + next.location + '）' : ''}`
          : `第 ${workState.weekNumber} 周 · 今日 ${todaySlots.length} 节课已全部结束`,
    };
  }

  /* ---------- 统一「今日计划时间轴」（含课表、穿搭、吃药、待办、睡眠） ---------- */
  function buildTodayTimeline(state) {
    const now = new Date();
    const today = todayKey(now);
    const items = [];

    // 1. 出门穿搭（07:30）
    if (state.enabledModules.wardrobe) {
      const wp = buildWardrobePlan(state);
      if (wp.pieces.length > 0) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 7, 30);
        items.push({
          id: 'tl_outfit',
          kind: 'outfit',
          kindLabel: '穿搭',
          time: '07:30',
          at,
          title: '出门穿：' + wp.pieces.slice(0, 3).map(p => p.name).join(' + '),
          subtitle: wp.reason,
          done: now.getHours() >= 10,
          overdue: false,
          canToggle: false,
        });
      }
    }

    // 2. 吃药计划
    if (state.enabledModules.medicine) {
      for (const med of state.medicines) {
        const [h, m] = (med.time || '08:00').split(':').map(Number);
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 8, m || 0);
        const taken = !!(med.takenDates && med.takenDates[today]);
        const overdue = !taken && at.getTime() < now.getTime() - 15 * 60000;
        items.push({
          id: `tl_med_${med.id}`,
          refId: med.id,
          kind: 'medicine',
          kindLabel: '吃药',
          time: med.time,
          at,
          title: `服药：${med.name}`,
          subtitle: `${med.dose || '按医嘱'}${taken ? ' · 已打卡' : overdue ? ' · 已过点未服' : ' · 待服'}`,
          done: taken,
          overdue,
          canToggle: true,
        });
      }
    }

    // 3. 今日课表
    if (state.enabledModules.work) {
      const workPlan = buildWorkPlan(state.work);
      for (const slot of workPlan.todaySlots) {
        const [h, m] = slot.startStr.split(':').map(Number);
        const [eh, em] = slot.endStr.split(':').map(Number);
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
        const endAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), eh, em);
        items.push({
          id: `tl_course_${slot.id}`,
          refId: slot.id,
          kind: 'work',
          kindLabel: '课表',
          time: slot.startStr,
          at,
          title: `${slot.name}`,
          subtitle: `${slot.startStr}–${slot.endStr}${slot.location ? ' · ' + slot.location : ''}`,
          done: endAt.getTime() < now.getTime(),
          overdue: false,
          canToggle: false,
        });
      }
    }

    // 4. 今日带时间的待办（含未完成的）
    if (state.enabledModules.tasks) {
      for (const t of state.tasks) {
        if (!t.dueAt) continue;
        const due = new Date(t.dueAt);
        const sameDay = todayKey(due) === today;
        const overdue = !t.done && due.getTime() < now.getTime();
        if (!sameDay && !overdue) continue;
        const hh = String(due.getHours()).padStart(2, '0');
        const mm = String(due.getMinutes()).padStart(2, '0');
        items.push({
          id: `tl_task_${t.id}`,
          refId: t.id,
          kind: 'task',
          kindLabel: '事项',
          time: `${hh}:${mm}`,
          at: due,
          title: t.title,
          subtitle: t.done ? '已完成' : overdue ? '已过截止时间，优先收尾' : '今日截止',
          done: !!t.done,
          overdue,
          canToggle: true,
        });
      }
    }

    // 5. 今晚建议上床时间
    if (state.enabledModules.sleep) {
      const sp = buildSleepPlan(state.sleep, state);
      const [bh, bm] = sp.bedTime.split(':').map(Number);
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), bh, bm);
      if (bh < 6) at.setDate(at.getDate() + 1);
      items.push({
        id: 'tl_sleep',
        kind: 'sleep',
        kindLabel: '睡眠',
        time: sp.bedTime,
        at,
        title: `准备上床睡觉（目标 ${sp.target}h）`,
        subtitle: `${sp.blockStart} 开始降刺激：${sp.ritual.actions[0]}`,
        done: false,
        overdue: false,
        canToggle: false,
      });
    }

    items.sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      return a.at - b.at;
    });

    // 标记下一件最紧迫的未完成事项
    const nextIdx = items.findIndex(x => !x.done);
    if (nextIdx >= 0) items[nextIdx].isNext = true;
    return items;
  }

  /* ---------- 计算「今日整体完成度」和「小智今日一句早报」 ---------- */
  function computeDailyPulse(state) {
    const today = todayKey();
    let total = 0;
    let completed = 0;

    // 待办
    const dueTasks = state.tasks.filter(t => t.dueAt || t.done);
    if (dueTasks.length > 0) {
      total += dueTasks.length;
      completed += dueTasks.filter(t => t.done).length;
    }
    // 吃药
    if (state.medicines.length > 0) {
      total += state.medicines.length;
      completed += state.medicines.filter(m => m.takenDates?.[today]).length;
    }
    // 三餐（最多计 3）
    const ml = state.meals.logs[today] || {};
    total += 3;
    completed += [ml.breakfast, ml.lunch, ml.dinner].filter(Boolean).length;
    // 健身
    total += 1;
    if (state.fitness.logs[today]?.done) completed += 1;
    // 睡眠记录
    total += 1;
    if (state.sleep.logs[today]) completed += 1;

    const pct = total === 0 ? 100 : Math.round((completed / total) * 100);
    const timeline = buildTodayTimeline(state);
    const nextItem = timeline.find(i => !i.done) || null;
    return { total, completed, pct, nextItem, timeline };
  }

  function buildDailyAiBrief(state) {
    const today = todayKey();
    const sp = buildSleepPlan(state.sleep, state);
    const tb = buildTaskBrief(state.tasks);
    const wp = buildWeatherAdvice(state.weather);
    const ml = state.meals.logs[today] || {};
    const fitDone = state.fitness.logs[today]?.done;
    const parts = [];

    if (sp.log) {
      if (sp.log.hours < sp.target - 0.5) {
        parts.push(`昨晚睡了 ${sp.log.hours} 小时有点少，辛苦啦，今晚 ${sp.bedTime} 就上床歇歇吧${sp.napNote ? '，中午记得补一小觉' : ''}`);
      } else {
        parts.push(`昨晚睡满 ${sp.log.hours} 小时，精神应该不错`);
      }
    } else {
      parts.push('昨晚的睡眠还没记，要不要现在补一笔');
    }

    if (tb.pending.length > 0) {
      parts.push(`还有 ${tb.pending.length} 件事，先做「${tb.mustDo[0].title}」就好，别给自己太大压力`);
    } else {
      parts.push('待办都清空了，今天可以安心啦');
    }

    if (!fitDone) {
      parts.push(`今天 ${state.weather.temperature}°C，${wp.umbrella ? '出门记得带伞' : '不赶时间的话，抽 20 分钟活动一下会更舒服'}`);
    } else if (!ml.dinner) {
      parts.push('今天运动已经达标，晚上吃清淡一点收个尾就好');
    }

    return parts.join('；') + '。';
  }

  /* ---------- 小智本地问答引擎 ---------- */
  function buildContextDigest(state) {
    const today = todayKey();
    const lines = [];
    const sp = buildSleepPlan(state.sleep, state);
    lines.push(`天气：${state.weather.city} ${state.weather.temperature}°C ${state.weather.condition}`);
    lines.push(sp.log ? `昨晚睡眠：${sp.log.hours} 小时（目标 ${sp.target} 小时，建议今晚 ${sp.bedTime} 睡）` : '昨晚睡眠：暂未记录');
    const tb = buildTaskBrief(state.tasks);
    lines.push(`待办：${tb.pending.length} 件未完成` + (tb.mustDo.length ? `（首要：${tb.mustDo.map(t => t.title).join('、')}）` : ''));
    const fit = state.fitness.logs[today];
    lines.push(fit?.done ? `健身：今日已完成 ${fit.minutes || 20} 分钟` : `健身：今日未完成，推荐「${buildFitnessRecommendation(state.fitness && state.fitness.prefs || {}, state.gender).plan.name}」`);
    const ml = state.meals.logs[today] || {};
    lines.push(`三餐打卡：早${ml.breakfast ? '✓' : '○'} 午${ml.lunch ? '✓' : '○'} 晚${ml.dinner ? '✓' : '○'}`);
    const medLeft = state.medicines.filter(m => !m.takenDates?.[today]).length;
    if (state.medicines.length) lines.push(`吃药：共 ${state.medicines.length} 种，今日还剩 ${medLeft} 次未服`);
    const wp = buildWorkPlan(state.work);
    lines.push(`课表：${wp.headline}`);
    if (state.aiConfig.includePeriod) {
      const pp = buildPeriodPlan(state.period);
      if (pp.hasData) lines.push(`生理期：${pp.phaseLabel}第 ${pp.cycleDay} 天（${pp.headline}）`);
    }
    return lines.join('\n');
  }

  function answerLocalBrain(query, state) {
    const q = (query || '').trim();
    const lower = q.toLowerCase();

    if (/^(你好|嗨|hi|hello|在吗|早上好|晚上好|哈喽)/i.test(q)) {
      return {
        badge: '',
        text: `你好呀，${state.userName}！我在本地随时待命。你可以问我今天睡眠/待办/吃药/课表/穿搭情况，或问「失眠怎么办」「肩颈疼」「熬夜怎么补救」。`,
      };
    }

    if (q.includes('你会什么') || q.includes('能做什么') || q.includes('怎么用')) {
      return {
        badge: '',
        text: '我可以：\n1. 汇总你的今日待办、昨晚睡眠、吃药进度、课表与天气穿搭；\n2. 解答常见作息、缓解肩颈、痛经护理、眼疲劳等本地生活常识；\n3. 遇到危险症状时第一时间提示就医，绝不瞎编诊断。',
      };
    }

    for (const sig of EMERGENCY_SIGNALS) {
      if (q.includes(sig)) {
        return {
          badge: '建议就医',
          emergency: true,
          text: `你提到了「${sig}」，这属于需要高度警惕的身体危险信号，不适合靠居家生活建议硬扛。\n请尽快联系家人陪同前往医院急诊或拨打急救电话 120，切勿延误。`,
        };
      }
    }

    // 个人数据查询
    const today = todayKey();
    if (q.includes('睡眠') || q.includes('睡得') || q.includes('睡了') || q.includes('昨晚') || q.includes('几点睡')) {
      const sp = buildSleepPlan(state.sleep, state);
      return {
        badge: '你的数据',
        text: sp.log
          ? `你昨晚记录睡了 ${sp.log.hours} 小时（目标 ${sp.target} 小时）。\n今晚建议 ${sp.bedTime} 上床，${sp.blockStart} 开始远离屏幕并做「${sp.ritual.actions[0]}」。${sp.napNote ? '\n' + sp.napNote : ''}`
          : `今天还没记录昨晚睡眠哦，可以在首页「睡眠」卡片点一下录入，我再帮你重算今晚建议上床时间（当前按 ${sp.bedTime} 估算）。`,
      };
    }

    if (q.includes('待办') || q.includes('做什么') || q.includes('任务') || q.includes('今天安排') || q.includes('课表') || q.includes('课程') || q.includes('上课')) {
      const tb = buildTaskBrief(state.tasks);
      const wp = buildWorkPlan(state.work);
      return {
        badge: '你的数据',
        text: `今天还剩 ${tb.pending.length} 件待办${tb.mustDo.length ? '，最优先的是：\n' + tb.mustDo.map((t, i) => `${i + 1}. ${t.title}`).join('\n') : '，已全部清空！'}\n\n课表方面：${wp.headline}`,
      };
    }

    if (q.includes('穿什么') || q.includes('穿搭') || q.includes('天气') || q.includes('带伞')) {
      const wa = buildWeatherAdvice(state.weather);
      const wp = buildWardrobePlan(state);
      return {
        badge: '你的数据',
        text: `${state.weather.city}当前 ${state.weather.temperature}°C（${state.weather.condition}）。\n建议：${wa.clothing}${wa.umbrella ? '，记得带伞' : '，无需带伞'}。\n衣橱搭配：${wp.pieces.map(p => p.name).join(' + ') || '暂无单品，可在衣品穿搭页添加'}。`,
      };
    }

    if (q.includes('吃药') || q.includes('药')) {
      const left = state.medicines.filter(m => !m.takenDates?.[today]);
      return {
        badge: '你的数据',
        text: state.medicines.length === 0
          ? '你目前没有设置常备药提醒。'
          : left.length === 0
            ? '今天的药品已经全部打卡服完啦！'
            : `今天还有 ${left.length} 次药待服：\n` + left.map(m => `• ${m.time} ${m.name}（${m.dose}）`).join('\n'),
      };
    }

    if (q.includes('吃什么') || q.includes('晚饭') || q.includes('午饭') || q.includes('早饭')) {
      const rec = buildMealRecommendation(state.meals && state.meals.prefs || {});
      if (rec.mode === 'ingredients') {
        return {
          badge: '你的数据',
          text: `按你现有的食材，可以做：\n${rec.dishes.map((d, i) => `${i + 1}. ${d.name}${d.ratio >= 1 ? '（食材齐全）' : '（还缺' + d.missing.join('、') + '）'}`).join('\n')}`,
        };
      }
      const plan = rec.plan;
      return {
        badge: '你的数据',
        text: `今天推荐「${plan.name}」（约 ${plan.totalCalories} 千卡）：\n• 早餐：${plan.breakfast.dish}\n• 午餐：${plan.lunch.dish}\n• 晚餐：${plan.dinner.dish}`,
      };
    }

    // 生活常识库匹配
    for (const topic of LIFE_TOPICS) {
      if (topic.keywords.some(kw => lower.includes(kw))) {
        const doctorNote = topic.seeDoctor
          ? '\n\n⚠️ 以上只是日常参考，不替代医生诊断。若症状持续、加重或出现前面提到的危险信号，请及时就医。'
          : '';
        return { badge: '本地常识', text: topic.answer + doctorNote };
      }
    }

    return {
      badge: '本地兜底',
      text: '这个问题超出了我本地常识库和你的记录范围，为避免编造信息我先说「不确定」。\n你可以点右上角进入「小智设置」填入 DeepSeek / OpenAI 兼容 Key 启用云端大模型，或换个关于你今日数据的问题问我。',
    };
  }

  /* ---------- 智能解析备忘中的时间以支持「建为事项」 ---------- */
  function detectMemoTime(text) {
    if (!text) return null;
    const match = text.match(/(今天|明天|后天)?\s*(\d{1,2})\s*[点:：](\d{1,2})?/);
    if (!match) return null;
    const dayWord = match[1] || '今天';
    const hour = Math.min(23, Math.max(0, parseInt(match[2], 10)));
    const minute = match[3] ? Math.min(59, Math.max(0, parseInt(match[3], 10))) : 0;
    const d = new Date();
    if (dayWord === '明天') d.setDate(d.getDate() + 1);
    if (dayWord === '后天') d.setDate(d.getDate() + 2);
    d.setHours(hour, minute, 0, 0);
    return {
      label: `${dayWord} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      iso: d.toISOString(),
    };
  }

  /* ---------- Web Crypto API 真加密备份（PBKDF2 + AES-GCM） ---------- */
  function bufToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBuf(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  async function deriveAesKey(password, salt) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptBackup(state, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(password, salt);
    const payload = new TextEncoder().encode(JSON.stringify({ exportedAt: new Date().toISOString(), app: 'wisdom_platform', data: state }));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload);
    return JSON.stringify({
      format: 'wisdom-platform-encrypted-v1',
      salt: bufToBase64(salt),
      iv: bufToBase64(iv),
      ciphertext: bufToBase64(cipher),
    }, null, 2);
  }

  async function decryptBackup(rawJson, password) {
    const envelope = JSON.parse(rawJson);
    if (envelope.format !== 'wisdom-platform-encrypted-v1') {
      throw new Error('不是有效的加密备份格式');
    }
    const salt = new Uint8Array(base64ToBuf(envelope.salt));
    const iv = new Uint8Array(base64ToBuf(envelope.iv));
    const cipher = base64ToBuf(envelope.ciphertext);
    const key = await deriveAesKey(password, salt);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    if (!parsed.data) throw new Error('备份内容损坏');
    return parsed.data;
  }

  function solarPhase(hour = new Date().getHours()) {
    if (hour >= 5 && hour < 10) return 'dawn';
    if (hour >= 10 && hour < 17) return 'day';
    if (hour >= 17 && hour < 21) return 'sunset';
    return 'night';
  }

  const THEME_OPTIONS = [
    { key: 'light', label: '白天', color: '#6b57d6', desc: '浅色液态玻璃' },
    { key: 'dark', label: '夜间', color: '#38bdf8', desc: '深空极光' },
    { key: 'warm', label: '暖阳', color: '#f59e0b', desc: '蜜桃暖调' },
    { key: 'forest', label: '森野', color: '#10b981', desc: '松绿自然' },
    { key: 'ocean', label: '海盐', color: '#3b82f6', desc: '蓝调清爽' },
    { key: 'rose', label: '樱花', color: '#ec4899', desc: '粉紫梦幻' },
    { key: 'arctic', label: '极地', color: '#4a6fa5', desc: '冰蓝清透' },
    { key: 'golden', label: '黄昏', color: '#e0a000', desc: '暖金琥珀' },
    { key: 'botanical', label: '植物园', color: '#4a7c59', desc: '草木自然' },
    { key: 'galaxy', label: '星夜', color: '#a490c2', desc: '午夜星河' },
  ];

  function resolveTheme(state) {
    const t = state && state.theme;
    return THEME_OPTIONS.some(o => o.key === t) ? t : 'light';
  }

  /* ---------- 跨模块智能联动引擎 ---------- */
  function computeSmartLinks(state) {
    const today = todayKey();
    const sleepLog = state.sleep.logs[today];
    const pp = buildPeriodPlan(state.period);
    const forecast = state.weather.forecast || [];
    const todayTemp = state.weather.temperature || 20;

    let fitnessTip = null;
    let mealTip = null;
    let wardrobeTip = null;

    if (pp.hasData && pp.cycleDay <= 5) {
      fitnessTip = '🌸 生理期第 ' + pp.cycleDay + ' 天：建议切换为「12 分钟轻柔舒缓」';
      mealTip = '🍵 经期护胃提示：优先温和好消化的热食';
    } else if (sleepLog && sleepLog.hours < 6.0) {
      fitnessTip = '😴 昨晚仅睡 ' + sleepLog.hours + 'h：避免高强度冲刺，推荐轻柔拉伸';
    }

    const upcomingCold = forecast.slice(1, 3).find(f => (todayTemp - (f.max ?? todayTemp)) >= 5 || (f.precip ?? 0) >= 60);
    if (upcomingCold) {
      wardrobeTip = `🧥 ${upcomingCold.day}预报${upcomingCold.text}（最低 ${upcomingCold.min}°C），提前备好防风外套`;
    }

    return { fitnessTip, mealTip, wardrobeTip };
  }

  function wmoToChinese(code) {
    if (code === 0) return '晴朗';
    if (code <= 3) return '多云';
    if (code <= 48) return '有雾';
    if (code <= 67) return '小雨';
    if (code <= 77) return '降雪';
    if (code <= 82) return '阵雨';
    return '雷阵雨';
  }

  async function fetchRealWeather(lat, lon) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,visibility` +
      `&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,relative_humidity_2m,visibility` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max,wind_speed_10m_max,sunrise,sunset` +
      `&timezone=auto&forecast_days=7`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('气象接口响应失败');
    const data = await res.json();
    const cur = data.current || {};
    if (cur.temperature_2m == null) throw new Error('气象接口未返回当前气温');
    const curTemp = Math.round(cur.temperature_2m);
    const cond = wmoToChinese(cur.weather_code ?? 1);
    const wind = cur.wind_speed_10m != null ? Math.round(cur.wind_speed_10m) : null;
    const dayLabels = ['今天', '明天', '后天'];
    const forecast = (data.daily?.time || []).slice(0, 7).map((dt, i) => {
      const d = new Date(dt + 'T00:00:00');
      const wd = '日一二三四五六'[d.getDay()];
      return {
        date: dt,
        day: dayLabels[i] || ('周' + wd),
        text: data.daily.weather_code?.[i] != null ? wmoToChinese(data.daily.weather_code[i]) : '',
        min: data.daily.temperature_2m_min?.[i] != null ? Math.round(data.daily.temperature_2m_min[i]) : null,
        max: data.daily.temperature_2m_max?.[i] != null ? Math.round(data.daily.temperature_2m_max[i]) : null,
        precip: data.daily.precipitation_probability_max?.[i] != null ? Math.round(data.daily.precipitation_probability_max[i]) : null,
        precipSum: data.daily.precipitation_sum?.[i] != null ? Number(data.daily.precipitation_sum[i]) : null,
        windMax: data.daily.wind_speed_10m_max?.[i] != null ? Math.round(data.daily.wind_speed_10m_max[i]) : null,
        sunrise: data.daily.sunrise?.[i] || '',
        sunset: data.daily.sunset?.[i] || '',
      };
    });
    const hourlyByDate = {};
    const hTimes = data.hourly?.time || [];
    hTimes.forEach((t, i) => {
      const dk = String(t).slice(0, 10);
      const hh = String(t).slice(11, 16);
      if (!hourlyByDate[dk]) hourlyByDate[dk] = [];
      const code = data.hourly.weather_code?.[i] ?? 1;
      const hourNum = parseInt(hh.slice(0, 2), 10);
      hourlyByDate[dk].push({
        date: dk, time: hh,
        temp: data.hourly.temperature_2m?.[i] != null ? Math.round(data.hourly.temperature_2m[i]) : null,
        feels: data.hourly.apparent_temperature?.[i] != null ? Math.round(data.hourly.apparent_temperature[i]) : null,
        icon: code === 0 ? (hourNum >= 19 || hourNum < 6 ? 'night' : 'sun') : (code <= 2 ? 'partly' : (code <= 48 ? 'fog' : 'rain')),
        condition: wmoToChinese(code),
        precipProb: data.hourly.precipitation_probability?.[i] != null ? Math.round(data.hourly.precipitation_probability[i]) : null,
        precipAmount: data.hourly.precipitation?.[i] != null ? Number(data.hourly.precipitation[i]) : null,
        windSpeed: data.hourly.wind_speed_10m?.[i] != null ? Math.round(data.hourly.wind_speed_10m[i]) : null,
        windDir: data.hourly.wind_direction_10m?.[i] != null ? Math.round(data.hourly.wind_direction_10m[i]) : null,
        humidity: data.hourly.relative_humidity_2m?.[i] != null ? Math.round(data.hourly.relative_humidity_2m[i]) : null,
        visibility: data.hourly.visibility?.[i] != null ? Math.round(data.hourly.visibility[i]) : null,
      });
    });
    const todayKeyLocal = todayKey();
    const todayHours = hourlyByDate[todayKeyLocal] || hourlyByDate[forecast[0]?.date] || [];
    const hourly = todayHours.filter((_, idx) => idx % 3 === 0).map(h => ({ time: h.time, temp: h.temp, icon: h.icon }));
    const nowIso = new Date().toISOString();
    return {
      city: '当前位置',
      condition: cond,
      temperature: curTemp,
      apparentTemp: cur.apparent_temperature != null ? Math.round(cur.apparent_temperature) : null,
      tempMin: forecast[0]?.min ?? null,
      tempMax: forecast[0]?.max ?? null,
      precip: forecast[0]?.precip ?? null,
      precipAmount: cur.precipitation != null ? Number(cur.precipitation) : null,
      uvIndex: data.daily?.uv_index_max?.[0] != null ? Math.round(data.daily.uv_index_max[0]) : null,
      windDay: wind,
      windDir: cur.wind_direction_10m != null ? Math.round(cur.wind_direction_10m) : null,
      humidity: cur.relative_humidity_2m != null ? Math.round(cur.relative_humidity_2m) : null,
      visibility: cur.visibility != null ? Math.round(cur.visibility) : null,
      aqi: null,
      aqiCategory: '',
      hourly,
      hourlyByDate,
      forecast,
      source: 'Open-Meteo',
      sourceLabel: 'Open-Meteo 实时气象接口',
      updatedAt: nowIso,
      fetchedAt: nowIso,
      forecastRange: forecast.length ? (forecast[0].date + ' 至 ' + forecast[forecast.length - 1].date) : '',
      timezone: data.timezone || '',
      locationToday: forecast[0]?.date || todayKeyLocal,
      utcOffsetSeconds: data.utc_offset_seconds != null && isFinite(Number(data.utc_offset_seconds)) ? Number(data.utc_offset_seconds) : null,
      lastSyncError: '',
    };
  }

  /* ---------- 定位：IP 兜底 + 城市名反查 ---------- */
  async function ipLocation() {
    try {
      const res = await fetch('https://ipwho.is/', { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return null;
      const j = await res.json();
      if (!j.success) return null;
      const lat = typeof j.latitude === 'number' ? j.latitude : parseFloat(j.latitude);
      const lon = typeof j.longitude === 'number' ? j.longitude : parseFloat(j.longitude);
      if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
      const city = String(j.city || j.region || j.country || '').trim();
      return { city, lat, lon };
    } catch (_) {
      return null;
    }
  }

  async function reverseGeocodeCity(lat, lon) {
    // BigDataCloud 免 Key 反查（Open-Meteo 地理编码按名称搜索，不接受 lat/lon）
    try {
      const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=zh`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return null;
      const j = await res.json();
      const city = String(j.city || j.locality || j.principalSubdivision || '').trim();
      const prov = String(j.principalSubdivision || '').trim();
      const loc = String(j.locality || '').trim();
      const parts = [];
      if (city) parts.push(city);
      if (prov && prov !== city) parts.push(prov);
      if (loc && loc !== city && loc !== prov) parts.push(loc);
      return parts.join(' · ') || String(j.countryName || '').trim() || null;
    } catch (_) {
      return null;
    }
  }

  function pickPetThought(state) {
    const now = new Date();
    const hour = now.getHours();
    const today = todayKey(now);
    const sp = buildSleepPlan(state.sleep, state);
    const tb = buildTaskBrief(state.tasks);
    const medLeft = state.medicines.filter(m => !m.takenDates?.[today]);
    const wa = buildWeatherAdvice(state.weather);

    const pool = [];
    if (hour >= 23 || hour < 5) {
      pool.push(`都 ${hour} 点啦，快去洗漱睡吧，熬夜我会心疼你的 🌙`);
    }
    if (sp.log && sp.log.hours < sp.target - 0.5) {
      pool.push(`昨晚才睡 ${sp.log.hours} 小时，辛苦啦，中午眯 15 分钟补补电 ⚡`);
    }
    if (medLeft.length > 0) {
      pool.push(`还有 ${medLeft.length} 次药没吃（${medLeft[0].name}），记得按时哦，身体要紧 💊`);
    }
    if (tb.pending.length > 0) {
      pool.push(`别慌，先抓住「${tb.mustDo[0].title}」，做完就轻松一半啦，我陪着你 ✨`);
    } else {
      pool.push('待办都清空啦，你今天真的超棒，好好休息一下吧 🎉');
    }
    if (wa.umbrella) {
      pool.push(`外面有雨，出门带把伞，别淋着自己 ☔`);
    }
    pool.push('戳我可以摸摸头，按住我可以拖到屏幕任意角落哦 ~');
    pool.push('点我右上角小菜单，我可以陪你开启 25 分钟番茄专注，一起加油 🍅');
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /* ---------- 周次解析（移植自源码 course_weeks.dart） ---------- */
  function parseWeeks(raw) {
    const text = (raw || '').trim();
    if (!text) return { ranges: [], badTokens: [], isEmpty: true, canonical: '' };
    const normalized = text
      .replace(/\s*[-－~～—]\s*/g, '-')
      .replace(/\s*([单双])/g, '$1');
    const seps = /[、,，;；/\s]+/;
    const tokenPattern = /^第?(\d{1,2})(?:\s*[-－~～—]\s*(\d{1,2}))?\s*周?\s*([单双])?$/;
    const ranges = [];
    const badTokens = [];
    for (const part of normalized.split(seps)) {
      const token = part.trim();
      if (!token) continue;
      const m = token.match(tokenPattern);
      if (!m) { badTokens.push(token); continue; }
      const a = parseInt(m[1], 10);
      const b = m[2] == null ? a : parseInt(m[2], 10);
      if (a < 1 || b < 1) { badTokens.push(token); continue; }
      const start = a <= b ? a : b;
      const end = a <= b ? b : a;
      const parity = m[3] === '单' ? 'odd' : m[3] === '双' ? 'even' : 'all';
      ranges.push({ start, end, parity });
    }
    return {
      ranges,
      badTokens,
      isEmpty: ranges.length === 0,
      canonical: ranges.map(r =>
        (r.start === r.end ? String(r.start) : `${r.start}-${r.end}`) +
        (r.parity === 'odd' ? '单' : r.parity === 'even' ? '双' : '')
      ).join(','),
    };
  }

  function weekContains(range, week) {
    if (week < range.start || week > range.end) return false;
    if (range.parity === 'odd') return week % 2 === 1;
    if (range.parity === 'even') return week % 2 === 0;
    return true;
  }

  function occursInWeek(ranges, week) {
    return ranges.some(r => weekContains(r, week));
  }

  function courseOccursInWeek(weeksRaw, weekNumber) {
    const text = (weeksRaw || '').trim();
    if (!text) return true; // 未设周次 = 全周
    const ranges = parseWeeks(text).ranges;
    if (ranges.length === 0) return true;
    return occursInWeek(ranges, weekNumber || 1);
  }

  /* ---------- 课表配色盘与文本导入解析（移植自 course_import.dart） ---------- */
  const COURSE_PALETTE = [
    '#4A6FA5', '#3E8E7E', '#B4657A', '#8A6BA8', '#C08453',
    '#5C7A8A', '#8A7D6B', '#4E8BA8', '#6B9B6E', '#B5726B',
  ];

  function colorForCourse(name) {
    let sum = 0;
    for (let i = 0; i < name.length; i++) sum = (sum + name.charCodeAt(i)) % 100000;
    return COURSE_PALETTE[sum % COURSE_PALETTE.length];
  }

  function splitCsvRow(line) {
    const out = [];
    let buf = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && i + 1 < line.length && line[i + 1] === '"') { buf += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) { out.push(buf); buf = ''; }
      else buf += ch;
    }
    out.push(buf);
    return out;
  }

  function splitRow(line) {
    if (line.includes('\t')) return line.split('\t').map(s => s.trim());
    return splitCsvRow(line).map(s => s.trim());
  }

  function splitRows(text) {
    const rows = [];
    let buf = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') {
        if (inQuotes && i + 1 < text.length && text[i + 1] === '"') { buf += '""'; i++; }
        else { inQuotes = !inQuotes; buf += ch; }
      } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
        if (buf) { rows.push(buf); buf = ''; }
      } else buf += ch;
    }
    if (buf) rows.push(buf);
    return rows;
  }

  function cleanPlaceholder(v) {
    const t = (v || '').trim();
    if (!t || t === '无' || t === '-' || t === '—' || t === '/' || t === 'N/A') return '';
    return t;
  }

  function parseWeekday(raw) {
    const t = (raw || '').trim();
    const direct = parseInt(t, 10);
    if (!Number.isNaN(direct) && String(direct) === t) {
      return (direct >= 1 && direct <= 7) ? direct : null;
    }
    const names = ['一', '二', '三', '四', '五', '六', '日'];
    const cleaned = t.replace(/星期/g, '').replace(/礼拜/g, '').replace(/周/g, '').trim();
    if (cleaned === '天') return 7;
    const idx = names.indexOf(cleaned);
    return idx < 0 ? null : idx + 1;
  }

  function parsePeriod(raw) {
    const t = (raw || '').replace(/节/g, '').replace(/第/g, '').trim();
    const v = parseInt(t, 10);
    if (Number.isNaN(v) || v < 1 || v > 20) return null;
    return v;
  }

  function parsePeriodRange(raw) {
    const t = (raw || '').replace(/节/g, '').replace(/第/g, '').trim();
    const m = t.match(/^(\d{1,2})\s*[-—~～]\s*(\d{1,2})$/);
    if (m) {
      const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (a >= 1 && b <= 20 && a <= b) return [a, b];
    }
    const v = parseInt(t, 10);
    if (!Number.isNaN(v) && v >= 1 && v <= 20) return [v, v];
    return null;
  }

  const HEADER_ALIASES = {
    '课程名称': 'name', '课程名': 'name', '课程': 'name', '科目': 'name', '名称': 'name',
    '教师': 'teacher', '老师': 'teacher', '任课教师': 'teacher', '授课教师': 'teacher', '上课教师': 'teacher',
    '教室': 'location', '地点': 'location', '上课地点': 'location', '上课教室': 'location', '场所': 'location', '位置': 'location',
    '星期': 'weekday', '星期几': 'weekday', '周几': 'weekday', '礼拜': 'weekday',
    '周数': 'weeks', '周次': 'weeks', '教学周': 'weeks', '上课周次': 'weeks',
    '开始节数': 'startPeriod', '开始节': 'startPeriod', '起始节': 'startPeriod',
    '结束节数': 'endPeriod', '结束节': 'endPeriod', '截止节': 'endPeriod',
    '节次': 'period', '节': 'period', '上课时间': 'period', '时间': 'period', '节数': 'period',
    '课表信息': 'blob', '课程信息': 'blob', '上课信息': 'blob', '课程详情': 'blob', '详细信息': 'blob',
  };

  const BLOB_NOISE = new Set([
    '校区', '选课', '备注', '备注：', '学分', '教学班', '教学班组成',
    '周数', '上课地点', '教师', '校区：',
  ]);

  function parseCourseBlob(blob) {
    const lines = blob.split(/\r\n|\r|\n/);
    let name = '';
    for (const raw of lines) {
      const t = raw.trim();
      if (!t) continue;
      if (BLOB_NOISE.has(t)) continue;
      if (t.includes('：') || t.includes(':')) continue;
      name = t;
      break;
    }
    const weeksMatch = blob.match(/周数\s*[:：]\s*([0-9,，、\-－~～—\s第单双周]+)/);
    const locationMatch = blob.match(/(?:上课地点|上课教室|教室|地点)\s*[:：]\s*([^\s:：]+)/);
    const teacherMatch = blob.match(/(?:教师|老师|任课教师|授课教师)\s*[:：]\s*([^\s:：]+)/);
    const weeksRaw = weeksMatch ? weeksMatch[1].trim() : '';
    if (!name || !weeksRaw) return null;
    return {
      name,
      teacher: teacherMatch ? teacherMatch[1].trim() : '',
      location: locationMatch ? locationMatch[1].trim() : '',
      weeksRaw,
    };
  }

  function parseCourseText(text) {
    const drafts = [];
    const errors = [];
    let headerSkipped = 0;

    const rows = [];
    for (const line of splitRows(text || '')) {
      const t = line.trim();
      if (!t) continue;
      rows.push(splitRow(line));
    }

    let cols = null;
    let headerRow = -1;
    for (let i = 0; i < rows.length; i++) {
      const map = {};
      for (let j = 0; j < rows[i].length; j++) {
        const f = HEADER_ALIASES[rows[i][j].trim()];
        if (f) map[f] = j;
      }
      if (Object.keys(map).length >= 3) { cols = map; headerRow = i; break; }
    }

    function looksLikeHeader(cells) {
      if (!cells.length) return false;
      const first = cells[0].replace(/"/g, '').trim();
      return first.includes('课程') || first.includes('名称');
    }

    let lastWeekday, lastStart, lastEnd;

    for (let i = 0; i < rows.length; i++) {
      if (i === headerRow) { headerSkipped++; continue; }
      const cells = rows[i];
      const lineNo = i + 1;
      const raw = cells.join(',');
      if (!cols && looksLikeHeader(cells)) { headerSkipped++; continue; }

      const at = (f) => (cols && cols[f] != null && cols[f] < cells.length) ? cells[cols[f]].trim() : '';

      const blobRaw = at('blob');
      const blob = blobRaw ? parseCourseBlob(blobRaw) : null;

      const name = at('name') || (blob ? blob.name : '');
      if (!name) { errors.push(`第 ${lineNo} 行：课程名称为空`); continue; }

      const weekday = parseWeekday(at('weekday')) ?? lastWeekday;
      if (weekday == null) { errors.push(`第 ${lineNo} 行：星期「${at('weekday')}」看不懂`); continue; }

      let start, end;
      const startRaw = at('startPeriod'), endRaw = at('endPeriod'), periodRaw = at('period');
      if (startRaw || endRaw) { start = parsePeriod(startRaw); end = parsePeriod(endRaw); }
      else if (periodRaw) { const r = parsePeriodRange(periodRaw); if (r) { start = r[0]; end = r[1]; } }
      else { start = lastStart; end = lastEnd; }
      if (start == null || end == null || start > end) { errors.push(`第 ${lineNo} 行：节次「${periodRaw}${startRaw}${endRaw}」看不懂`); continue; }

      const weeksRaw = at('weeks') || (blob ? blob.weeksRaw : '');
      const weeksResult = parseWeeks(weeksRaw);
      if (weeksResult.isEmpty) { errors.push(`第 ${lineNo} 行：周数「${weeksRaw}」看不懂，示例：1-16、1-5、7-11单`); continue; }
      if (weeksResult.badTokens.length) { errors.push(`第 ${lineNo} 行：周数里有认不出的部分：${weeksResult.badTokens.join('、')}`); continue; }

      const teacher = at('teacher') || (blob ? blob.teacher : '');
      const location = at('location') || (blob ? blob.location : '');

      drafts.push({
        name,
        teacher: cleanPlaceholder(teacher),
        location: cleanPlaceholder(location),
        weekday,
        startPeriod: start,
        endPeriod: end,
        weeks: weeksResult.canonical,
        color: colorForCourse(name),
      });
      lastWeekday = weekday; lastStart = start; lastEnd = end;
    }

    return { drafts, errors, headerSkipped };
  }

  /* ---------- 作息校验与生成（移植自 work_periods.dart） ---------- */
  const MIN_PERIOD_COUNT = 4;
  const MAX_PERIOD_COUNT = 14;
  const MIN_PERIOD_MINUTES = 5;
  const MAX_PERIOD_MINUTES = 180;

  function checkSchedule(starts, ends) {
    const blocking = [];
    const warnings = [];
    if (starts.length !== ends.length) return { blocking: ['开始时间和结束时间对不上'], warnings };
    if (starts.length < MIN_PERIOD_COUNT) blocking.push(`至少 ${MIN_PERIOD_COUNT} 节`);
    if (starts.length > MAX_PERIOD_COUNT) blocking.push(`最多 ${MAX_PERIOD_COUNT} 节`);
    for (let i = 0; i < starts.length; i++) {
      const s = starts[i], e = ends[i];
      if (s < 0 || s >= 1440) { blocking.push(`第${i + 1}节开始时间不在 00:00-23:59 内`); continue; }
      if (e > 1440) { blocking.push(`第${i + 1}节下课已经过了零点`); continue; }
      if (e <= s) { blocking.push(`第${i + 1}节下课没有晚于上课`); continue; }
      const dur = e - s;
      if (dur < MIN_PERIOD_MINUTES || dur > MAX_PERIOD_MINUTES) blocking.push(`第${i + 1}节时长 ${dur} 分钟，需在 ${MIN_PERIOD_MINUTES}-${MAX_PERIOD_MINUTES} 之间`);
    }
    for (let i = 1; i < starts.length; i++) {
      if (starts[i] <= starts[i - 1]) blocking.push(`第${i + 1}节没有晚于第${i}节，顺序反了`);
    }
    if (blocking.length) return { blocking, warnings };
    for (let i = 1; i < starts.length; i++) {
      const gap = starts[i] - ends[i - 1];
      if (gap < 0) warnings.push(`第${i}节和第${i + 1}节重叠 ${-gap} 分钟`);
      else if (gap === 0) warnings.push(`第${i}节和第${i + 1}节之间没有课间`);
    }
    return { blocking, warnings };
  }

  function checkPeriods(starts, minutes) {
    return checkSchedule(starts, starts.map(s => s + minutes));
  }

  function generateSchedule(firstStart, minutes, breakMinutes, count) {
    const n = Math.min(MAX_PERIOD_COUNT, Math.max(MIN_PERIOD_COUNT, count));
    const step = minutes + (breakMinutes < 0 ? 0 : breakMinutes);
    const safeStep = step <= 0 ? minutes : step;
    const starts = [];
    for (let i = 0; i < n; i++) starts.push(firstStart + i * safeStep);
    return { starts, ends: starts.map(s => s + minutes) };
  }

  function coursesBeyond(rows, periodCount) {
    const out = [];
    for (const r of rows) {
      const last = r.endPeriod < r.startPeriod ? r.startPeriod : r.endPeriod;
      if (last > periodCount) out.push(`${r.name}（第${r.startPeriod}-${r.endPeriod}节）`);
    }
    return out;
  }

  /* ---------- 精选居家动作库（移植自 fitness_library.dart） ---------- */
  const FITNESS_LIBRARY = [
    { id: 'squat', name: '徒手深蹲', group: '腿', reps: '12 次', cues: ['蹲至大腿平行地面', '膝盖朝脚尖方向，不内扣'], risks: ['膝'], reason: '复合动作，单位时间消耗最高', alt: [{ c: '膝前不适', n: '箱式浅蹲', p: '2×12' }, { c: '平衡差', n: '扶椅背深蹲', p: '2×12' }] },
    { id: 'glute_bridge', name: '臀桥', group: '臀', reps: '15 次', cues: ['顶点停 1 秒', '用臀发力，不用腰顶'], risks: ['腰'], reason: '久坐人群友好，零噪音', alt: [{ c: '腰部不适', n: '小幅度臀桥', p: '2×12' }, { c: '想进阶', n: '单腿臀桥', p: '2×10/侧' }] },
    { id: 'box_squat', name: '箱式浅蹲', group: '腿', reps: '12 次', cues: ['坐到椅面即起', '膝角不小于 90°'], risks: [], reason: '膝友好、幅度可控', alt: [{ c: '膝仍不适', n: '靠墙静蹲', p: '3×20 秒' }] },
    { id: 'wall_sit', name: '靠墙静蹲', group: '腿', reps: '30 秒', cues: ['背贴墙，膝不内扣', '均匀呼吸'], risks: ['膝'], reason: '无跳跃、完全静音', alt: [{ c: '膝痛', n: '高位静蹲（膝角 120°）', p: '3×20 秒' }] },
    { id: 'reverse_lunge', name: '反向弓步蹲', group: '腿', reps: '8/侧', cues: ['前膝对准脚尖', '后脚掌轻触地'], risks: ['膝'], reason: '单侧稳定，兼顾热量消耗', alt: [{ c: '膝盖不稳', n: '扶墙静态分腿蹲', p: '2×20 秒/侧' }] },
    { id: 'calf_raise', name: '提踵', group: '腿', reps: '15 次', cues: ['下放 3 秒缓慢控制', '顶点停 1 秒'], risks: [], reason: '补齐小腿，跑跳基础', alt: [{ c: '平衡差', n: '扶墙提踵', p: '3×15' }] },
    { id: 'knee_pushup', name: '跪姿俯卧撑', group: '胸', reps: '8 次', cues: ['身体一条线，不塌腰', '肘与身体约 45°'], risks: ['腕', '肩'], reason: '无器械推类首选，负荷可调', alt: [{ c: '力量不足', n: '推墙俯卧撑', p: '2×10' }, { c: '手腕不适', n: '握拳撑地俯卧撑', p: '2×8' }] },
    { id: 'pushup', name: '标准俯卧撑', group: '胸', reps: '10 次', cues: ['核心收紧', '胸口接近地面'], risks: ['肩', '腕'], reason: '徒手增肌主力', alt: [{ c: '肩不适', n: '跪姿俯卧撑', p: '3×10' }] },
    { id: 'db_bench', name: '哑铃卧推', group: '胸', reps: '8-10 次', cues: ['肩胛后收下沉', '手腕保持中立'], risks: ['肩'], reason: '胸大肌负荷最大', alt: [{ c: '没有凳子', n: '地板卧推', p: '4×8-10' }, { c: '没有哑铃', n: '标准俯卧撑', p: '3×12' }] },
    { id: 'incline_bench', name: '上斜哑铃卧推', group: '胸', reps: '10 次', cues: ['靠背约 30°', '肩不耸起'], risks: ['肩'], reason: '补上胸厚度', alt: [{ c: '没有斜凳', n: '脚垫高地板卧推', p: '3×10' }] },
    { id: 'db_fly', name: '哑铃飞鸟', group: '胸', reps: '12 次', cues: ['肘微屈，不超伸', '下放到胸口有拉伸感'], risks: ['肩'], reason: '增加胸部张力时间', alt: [{ c: '肩不适', n: '宽距俯卧撑', p: '3×10' }] },
    { id: 'close_pushup', name: '窄距俯卧撑', group: '臂', reps: '10 次', cues: ['双手与肩同宽', '肘贴身不外张'], risks: ['腕'], reason: '三头的徒手动作', alt: [{ c: '手腕不适', n: '凳上臂屈伸', p: '3×10' }] },
    { id: 'db_row', name: '俯身哑铃划船', group: '背', reps: '10 次', cues: ['背部平直不弓腰', '肘拉向髋部'], risks: ['腰'], reason: '背部厚度主力', alt: [{ c: '腰部不适', n: '坐姿弹力带划船', p: '3×12' }, { c: '没有哑铃', n: '俯卧 Y-T-W', p: '2×10' }] },
    { id: 'band_row', name: '弹力带坐姿划船', group: '背', reps: '12 次', cues: ['先收肩胛再拉', '躯干不后仰'], risks: [], reason: '腰友好、低噪音', alt: [{ c: '没有弹力带', n: '毛巾等长划船', p: '5×5 秒' }] },
    { id: 'ytw', name: '俯卧 Y-T-W', group: '背', reps: '10 次/字母', cues: ['拇指朝上，慢速不借力', '肩胛主动下沉'], risks: ['肩'], reason: '改善圆肩，零器械零噪音', alt: [{ c: '肩不适', n: '只做 Y 字', p: '2×10' }] },
    { id: 'inverted_row', name: '反向划船（桌下）', group: '背', reps: '6-8 次', cues: ['身体一条线', '胸口贴近桌沿'], risks: ['肩'], reason: '徒手拉类进阶', alt: [{ c: '没有稳固桌子', n: '毛巾等长划船', p: '5×5 秒' }] },
    { id: 'db_press', name: '哑铃肩上推举', group: '肩', reps: '10 次', cues: ['不耸肩', '核心收紧，不塌腰'], risks: ['肩'], reason: '肩部整体围度', alt: [{ c: '肩痛', n: '前平举（不超过 90°）', p: '3×12' }] },
    { id: 'lateral_raise', name: '哑铃侧平举', group: '肩', reps: '12 次', cues: ['小重量，肘微屈', '抬到肩高即可'], risks: ['肩'], reason: '肩宽视觉效果', alt: [{ c: '没有哑铃', n: '水瓶侧平举', p: '3×15' }] },
    { id: 'curl', name: '哑铃弯举', group: '臂', reps: '12 次', cues: ['肘固定在体侧', '下放 2 秒'], risks: ['肘'], reason: '手臂线条', alt: [{ c: '没有哑铃', n: '水瓶弯举', p: '3×15' }] },
    { id: 'bench_dip', name: '凳上臂屈伸', group: '臂', reps: '10 次', cues: ['肘向后，不耸肩', '下沉到肘约 90°'], risks: ['肩', '腕'], reason: '三头负荷集中', alt: [{ c: '肩不适', n: '窄距俯卧撑', p: '3×10' }] },
    { id: 'dead_bug', name: '死虫', group: '核心', reps: '8/侧', cues: ['腰贴地', '对侧手脚缓慢伸展，呼气'], risks: ['腰'], reason: '腰友好、零噪音', alt: [{ c: '腰部不适', n: '只做对侧手脚', p: '2×6/侧' }] },
    { id: 'plank', name: '平板支撑', group: '核心', reps: '40 秒', cues: ['不塌腰不撅臀', '均匀呼吸'], risks: ['腰', '腕'], reason: '抗伸展，体态基础', alt: [{ c: '腰痛', n: '跪姿平板', p: '3×30 秒' }] },
    { id: 'bird_dog', name: '鸟狗', group: '核心', reps: '8/侧', cues: ['骨盆不旋转', '伸展时呼气'], risks: ['腰'], reason: '脊柱稳定，低噪音', alt: [{ c: '平衡差', n: '扶墙鸟狗', p: '2×8/侧' }] },
    { id: 'march', name: '原地快走/踏步', group: '心肺', reps: '2 分钟', cues: ['能说话的中等强度', '手臂自然摆动'], risks: [], reason: '零冲击、零噪音的有氧', alt: [{ c: '膝痛', n: '坐姿踩踏', p: '2 分钟' }] },
    { id: 'knee_march', name: '站姿提膝', group: '心肺', reps: '30 秒', cues: ['交替提膝至髋高', '落地轻放'], risks: [], reason: '开合跳的低冲击替代', alt: [{ c: '平衡差', n: '扶椅提膝', p: '30 秒×2' }] },
    { id: 'jumping_jack', name: '开合跳', group: '心肺', reps: '30 秒', cues: ['前脚掌落地', '落地屈膝缓冲'], risks: ['膝'], reason: '心率提升快（噪音中，宿舍禁用）', alt: [{ c: '膝不适 / 公寓', n: '站姿提膝', p: '30 秒×3' }] },
    { id: 'mountain_climber', name: '登山跑', group: '心肺', reps: '20 秒', cues: ['肩在手腕正上方', '核心收紧不塌腰'], risks: ['腕', '腰'], reason: '高强度间歇（噪音中，宿舍禁用）', alt: [{ c: '腕/腰不适', n: '死虫 + 原地踏步', p: '各 40 秒' }] },
    { id: 'cat_cow', name: '猫牛式', group: '恢复', reps: '8 次', cues: ['配合呼吸缓慢活动', '不憋气'], risks: ['膝'], reason: '缓解久坐僵硬，静音', alt: [{ c: '膝痛', n: '坐姿脊柱屈伸', p: '2×8' }] },
    { id: 'child_pose', name: '婴儿式', group: '恢复', reps: '45 秒', cues: ['腹部放松', '不追求下压幅度'], risks: ['膝'], reason: '放松下背，经期友好', alt: [{ c: '膝痛', n: '坐姿前屈', p: '2×45 秒' }] },
    { id: 'breathing', name: '腹式呼吸', group: '恢复', reps: '2 分钟', cues: ['吸气 4 秒 / 呼气 6 秒', '肩颈放松'], risks: [], reason: '降低交感兴奋，帮助入睡', alt: [{ c: '鼻塞', n: '自然呼吸放松', p: '2 分钟' }] },
    { id: 'crunch', name: '卷腹', group: '核心', reps: '15 次', cues: ['下背贴地，用腹部发力', '脖子不要用力'], risks: ['颈'], reason: '腹部基础动作，徒手可做', alt: [{ c: '脖子不适', n: '死虫', p: '10 次/侧' }] },
    { id: 'russian_twist', name: '俄罗斯转体', group: '核心', reps: '16 次', cues: ['坐姿后仰，转动躯干', '脚可落地降难度'], risks: ['腰'], reason: '练侧腹/腰部线条', alt: [{ c: '腰部不适', n: '鸟狗', p: '8 次/侧' }] },
    { id: 'side_plank', name: '侧平板支撑', group: '核心', reps: '30 秒/侧', cues: ['身体一条直线', '髋部不要下沉'], risks: ['肩'], reason: '强化核心稳定', alt: [{ c: '肩不适', n: '鸟狗', p: '8 次/侧' }] },
    { id: 'arm_circles', name: '手臂绕环', group: '肩', reps: '20 圈', cues: ['小幅度绕环活动肩关节', '不耸肩'], risks: [], reason: '零器械激活肩部', alt: [] },
    { id: 'wall_angel', name: '靠墙天使', group: '肩', reps: '10 次', cues: ['背贴墙，手臂贴墙上下滑动', '别耸肩'], risks: [], reason: '改善肩颈，零器械', alt: [] },
    { id: 'tricep_pushup', name: '窄距跪姿俯卧撑', group: '臂', reps: '10 次', cues: ['双手窄距', '肘贴身不外张'], risks: ['腕'], reason: '徒手练手臂后侧', alt: [{ c: '手腕不适', n: '推墙俯卧撑', p: '12 次' }] },
    { id: 'wall_pushup', name: '推墙俯卧撑', group: '胸', reps: '12 次', cues: ['手撑墙，身体一条线', '慢下慢起'], risks: [], reason: '新手友好的徒手推类', alt: [] },
    { id: 'superman', name: '俯卧挺身', group: '背', reps: '12 次', cues: ['俯卧，手脚同时抬起', '下放缓慢不砸'], risks: ['腰'], reason: '徒手练背，零器械', alt: [{ c: '腰部不适', n: '毛巾等长划船', p: '5×5 秒' }] },
    { id: 'towel_row', name: '毛巾等长划船', group: '背', reps: '5×5 秒', cues: ['双手拉毛巾两端向两侧拉紧', '无器械也能练背'], risks: [], reason: '零器械背部激活', alt: [] },
    // ---- 臀腿补充 ----
    { id: 'glute_clamshell', name: '蚌式开合', group: '臀', reps: '15 次/侧', cues: ['侧卧屈膝，双脚并拢', '用臀部发力打开上侧膝盖'], risks: ['髋'], reason: '激活臀中肌，零器械', alt: [{ c: '腰部不适', n: '侧卧侧抬腿', p: '15 次/侧' }] },
    { id: 'side_leg_raise', name: '侧卧侧抬腿', group: '臀', reps: '15 次/侧', cues: ['身体一条直线侧卧', '上侧腿向上抬，不翻髋'], risks: ['髋'], reason: '改善臀侧线条，零器械', alt: [] },
    { id: 'hip_thrust', name: '臀推', group: '臀', reps: '12 次', cues: ['上背靠沙发/凳子边缘', '顶峰夹紧臀部停 1 秒'], risks: ['腰'], reason: '翘臀主力动作（靠椅子/沙发）', alt: [{ c: '没有沙发', n: '臀桥', p: '15 次' }] },
    { id: 'sumo_squat', name: '相扑深蹲', group: '臀', reps: '12 次', cues: ['双脚宽于肩，脚尖外展', '下蹲时膝盖对准脚尖'], risks: ['膝'], reason: '侧重臀内侧与大腿内侧', alt: [] },
    { id: 'step_up', name: '上台阶', group: '腿', reps: '10 次/侧', cues: ['整只脚踩稳台阶', '用前腿发力站起，不借力'], risks: ['膝'], reason: '练腿和心肺，有台阶/椅子即可', alt: [{ c: '没有台阶', n: '原地高抬腿', p: '30 秒' }] },
    { id: 'single_leg_balance', name: '单腿站立', group: '腿', reps: '30 秒/侧', cues: ['目视前方固定一点', '核心收紧，不晃'], risks: [], reason: '练平衡与脚踝稳定', alt: [{ c: '不稳', n: '扶墙单腿站立', p: '30 秒/侧' }] },
    // ---- 核心补充 ----
    { id: 'leg_raise', name: '仰卧举腿', group: '核心', reps: '12 次', cues: ['下背贴地', '腿放下时缓慢不砸地'], risks: ['腰'], reason: '强化下腹，躺着就能练', alt: [{ c: '腰部不适', n: '屈膝仰卧举腿', p: '12 次' }] },
    { id: 'bicycle_crunch', name: '自行车卷腹', group: '核心', reps: '16 次', cues: ['对侧手肘靠近膝盖', '下背贴地，不要甩脖子'], risks: ['颈', '腰'], reason: '练腹部与侧腹', alt: [{ c: '脖子不适', n: '死虫', p: '10 次/侧' }] },
    { id: 'side_crunch', name: '侧卧卷腹', group: '核心', reps: '12 次/侧', cues: ['侧卧屈膝，手放耳侧', '用侧腹带动上身起'], risks: ['颈'], reason: '练侧腹和腰线', alt: [] },
    { id: 'hollow_hold', name: '空心支撑', group: '核心', reps: '20 秒', cues: ['仰卧，下背紧贴地面', '手脚离地，身体呈小舟形'], risks: ['腰'], reason: '深层核心控制', alt: [{ c: '腰不适', n: '死虫', p: '10 次/侧' }] },
    // ---- 心肺补充 ----
    { id: 'high_knees', name: '高抬腿', group: '心肺', reps: '30 秒', cues: ['交替提膝到髋部高度', '前脚掌落地轻'], risks: ['膝'], reason: '提高心率，零器械', alt: [{ c: '膝不适/公寓', n: '原地踏步', p: '1 分钟' }] },
    { id: 'burpee', name: '波比跳', group: '心肺', reps: '10 次', cues: ['下蹲撑地→跳成平板→收回→起身跳', '落地屈膝缓冲'], risks: ['膝', '腕', '腰'], reason: '全身燃脂高效（噪音中，宿舍禁用）', alt: [{ c: '强度太大', n: '半程波比（不跳）', p: '8 次' }] },
    { id: 'jog_in_place', name: '原地慢跑', group: '心肺', reps: '1 分钟', cues: ['前脚掌轻落地', '摆臂自然，呼吸均匀'], risks: [], reason: '零器械有氧，低噪音', alt: [] },
    { id: 'shadow_boxing', name: '空击拳', group: '心肺', reps: '40 秒', cues: ['核心收紧，出拳吐气', '手腕不要甩'], risks: ['肩'], reason: '解压又能提高心率，低噪音', alt: [] },
    // ---- 手臂/背补充 ----
    { id: 'wall_tricep', name: '墙面臂屈伸', group: '臂', reps: '12 次', cues: ['面对墙站立，双手撑墙', '屈肘靠近墙再推回'], risks: ['腕'], reason: '零器械练手臂，新手友好', alt: [] },
    { id: 'water_bottle_raise', name: '水瓶侧平举', group: '肩', reps: '12 次', cues: ['双手各握一瓶水', '肘微屈，抬到肩高'], risks: ['肩'], reason: '两个水瓶就能练肩', alt: [] },
    { id: 'water_bottle_curl', name: '水瓶弯举', group: '臂', reps: '12 次', cues: ['肘固定在体侧', '慢放 2 秒'], risks: ['肘'], reason: '用矿泉水瓶练手臂', alt: [] },
    { id: 'backpack_row', name: '背包划船', group: '背', reps: '12 次', cues: ['双肩包塞几本书当负重', '俯身拉到腹部，背保持平直'], risks: ['腰'], reason: '居家用背包练背', alt: [] },
    // ---- 恢复拉伸 ----
    { id: 'neck_stretch', name: '颈侧拉伸', group: '恢复', reps: '20 秒/侧', cues: ['头轻轻向一侧倒，另一手轻搭头上', '不耸肩，肩膀下沉'], risks: [], reason: '缓解低头族肩颈僵硬', alt: [] },
    { id: 'hamstring_stretch', name: '大腿后侧拉伸', group: '恢复', reps: '30 秒/侧', cues: ['坐姿一腿伸直，脚尖回勾', '从髋部向前折叠，背挺直'], risks: [], reason: '放松久坐紧张的大腿后侧', alt: [] },
    { id: 'quad_stretch', name: '大腿前侧拉伸', group: '恢复', reps: '30 秒/侧', cues: ['站姿拉脚踝向臀部', '膝盖并拢，不塌腰'], risks: ['膝'], reason: '跑完步/练腿后放松大腿前侧', alt: [{ c: '平衡差', n: '扶墙拉伸', p: '30 秒/侧' }] },
    { id: 'shoulder_stretch', name: '肩部拉伸', group: '恢复', reps: '20 秒/侧', cues: ['手臂伸直横过胸前', '另一只手轻轻压向身体'], risks: [], reason: '久坐后放松肩膀', alt: [] },
    { id: 'foam_roll', name: '泡沫轴放松', group: '恢复', reps: '5 分钟', cues: ['在大腿、小腿、背部缓慢滚动', '遇酸痛点停留 20 秒'], risks: [], reason: '缓解肌肉紧张，运动后推荐', alt: [{ c: '没有泡沫轴', n: '用网球/水瓶代替', p: '5 分钟' }] },
  ];

  const FITNESS_GROUPS = ['腿', '臀', '胸', '背', '肩', '臂', '核心', '心肺', '恢复'];

  /* ---------- 生理期周期算法（移植自 cycle.dart） ---------- */
  function cycleDayOn(period, date) {
    if (!period || !period.lastStartDate) return null;
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const [sy, sm, sd] = period.lastStartDate.split('-').map(Number);
    const start = new Date(sy, sm - 1, sd);
    const diff = Math.round((day - start) / 86400000);
    if (diff < 0) return null;
    const cycle = (period.cycleLength && period.cycleLength > 0) ? period.cycleLength : 28;
    if (diff >= cycle) return null;
    return diff + 1;
  }

  function phaseOf(cycleDay) {
    if (cycleDay <= 5) return { key: 'menstrual', label: '经期', hint: '以舒缓为主，别硬练' };
    if (cycleDay <= 13) return { key: 'follicular', label: '卵泡期', hint: '精力回升，适合加量' };
    if (cycleDay <= 16) return { key: 'ovulation', label: '排卵期', hint: '状态最好，注意关节稳定' };
    return { key: 'luteal', label: '黄体期', hint: '易水肿和烦躁，减盐补镁' };
  }

  function daysToNextPeriod(cycleDay, cycleLength) {
    if (cycleDay == null || cycleDay < 1) return null;
    const cycle = (cycleLength && cycleLength > 0) ? cycleLength : 28;
    if (cycleDay > cycle) return null;
    return cycle - cycleDay + 1;
  }

  /* ---------- 自定义模块模板库：用户输入模块名后自动匹配，直接可用 ---------- */
  const CUSTOM_MODULE_TEMPLATES = [
    { id: 'water', name: '喝水打卡', keys: ['喝水', '饮水', '每天喝水', '八杯水'], icon: 'water', color: '#0E7490',
      desc: '每天规律补水，保持身体水分', goal: '每天喝够 1500~1700ml（约 7~8 杯）',
      tips: ['起床后先喝一杯温水', '分次小口喝，每次约 200ml', '尿色淡黄说明喝够了'] },
    { id: 'words', name: '背单词', keys: ['背单词', '单词', '英语单词', '词汇', '记单词'], icon: 'note', color: '#4C8C7A',
      desc: '每天积累一点英语词汇', goal: '每天 20 个新词 + 复习旧词',
      tips: ['少量多次，早晚各 10 分钟', '用「看英文想中文」自测，别只看不考', '隔 1 天、3 天、7 天各复习一次'] },
    { id: 'read', name: '读书打卡', keys: ['读书', '看书', '阅读', '每天阅读'], icon: 'note', color: '#C08A52',
      desc: '每天给自己一段安静的阅读时间', goal: '每天阅读 20~30 分钟',
      tips: ['睡前把手机放远，读纸质书更容易专注', '读完记一句话感想就够了', '固定时间、固定地点更容易坚持'] },
    { id: 'early_sleep', name: '早睡打卡', keys: ['早睡', '不熬夜', '早睡早起', '按时睡觉', '11点睡'], icon: 'sleep', color: '#7E6FA8',
      desc: '早点睡觉，第二天状态更好', goal: '23:00 前上床放下手机',
      tips: ['睡前 30 分钟远离屏幕', '把手机放到够不到的地方充电', '固定起床时间，白天多晒太阳'] },
    { id: 'early_rise', name: '早起打卡', keys: ['早起', '按时起床', '早起打卡'], icon: 'sun', color: '#C08A52',
      desc: '早起让一天变得更从容', goal: '07:00 前起床',
      tips: ['闹钟放远一点，必须下床才关得掉', '前一晚准备好第二天的衣服和早餐', '起来后立刻拉开窗帘见光'] },
    { id: 'exercise', name: '运动打卡', keys: ['运动', '锻炼', '健身打卡', '跑步', '拉伸', '瑜伽', '每天运动'], icon: 'fitness', color: '#6B9B6E',
      desc: '每天动一动，身体会感谢你', goal: '每天运动 20~30 分钟',
      tips: ['不必一开始就很猛，先做到「每天动起来」', '热身 5 分钟、拉伸 5 分钟别省', '散步、拉伸、跳绳都算数'] },
    { id: 'meditate', name: '冥想打卡', keys: ['冥想', '正念', '呼吸练习', '静心'], icon: 'heart', color: '#8A6BA8',
      desc: '用几分钟安静下来，缓解焦虑', goal: '每天 5~10 分钟',
      tips: ['找个安静的地方坐下，闭眼专注呼吸', '走神很正常，发现走神就轻轻拉回来', '可以搭配 4-7-8 呼吸（吸 4 秒、屏 7 秒、呼 8 秒）'] },
    { id: 'accounting', name: '记账打卡', keys: ['记账', '省钱', '存钱', '理财'], icon: 'check', color: '#4A78C2',
      desc: '看清钱花在哪，慢慢攒下钱', goal: '每天睡前记下当天开销',
      tips: ['只记大项也有效：餐饮、交通、网购', '发薪日先存 20% 再花', '想买的东西先放购物车 24 小时'] },
    { id: 'diary', name: '写日记', keys: ['日记', '写日记', '复盘', '手账'], icon: 'note', color: '#C77BC4',
      desc: '记下今天的感受和小收获', goal: '每天写 3 行字或一句话',
      tips: ['不用写长：今天做了什么 + 感受 + 明天想做什么', '睡前写还能帮大脑「关机」', '写不出来就写「今天很普通」也算'] },
    { id: 'skincare', name: '护肤打卡', keys: ['护肤', '防晒', '洗脸', '敷面膜'], icon: 'star', color: '#C77BC4',
      desc: '简单几步，坚持比贵价品重要', goal: '早晚洁面 + 保湿 + 白天防晒',
      tips: ['温水洗脸，不要用力搓', '防晒霜全脸约一元硬币大小', '少熬夜、少挤痘痘'] },
    { id: 'fruit', name: '吃水果 / 补维生素', keys: ['吃水果', '水果', '维生素', '保健品'], icon: 'meal', color: '#C09358',
      desc: '每天补充水果和营养', goal: '每天 1~2 份水果（约 200~350g）',
      tips: ['选整果而不是果汁', '换着颜色吃：深色水果花青素更多', '维生素类按说明书吃，别叠加多种同类'] },
    { id: 'tidy', name: '整理打卡', keys: ['整理', '打扫', '收拾房间', '断舍离', '收纳'], icon: 'star', color: '#0E7490',
      desc: '每天整理一点点，环境清爽心情也好', goal: '每天整理 10 分钟',
      tips: ['先从一个抽屉或桌面开始', '一年没用过的东西考虑断舍离', '用完随手归位比大扫除更省事'] },
    { id: 'less_phone', name: '少玩手机', keys: ['少玩手机', '不看手机', '护眼', '少刷手机', '睡前不玩手机'], icon: 'star', color: '#60798C',
      desc: '减少无意识刷手机的时间', goal: '每天刷手机控制在 2 小时内，睡前 30 分钟不看',
      tips: ['把娱乐 App 的通知关掉', '手机放另一个房间充电', '想刷手机时先起身倒杯水、看窗外 20 秒'] },
    { id: 'study', name: '学习打卡', keys: ['学习', '自习', '学英语', '复习', '专注学习'], icon: 'school', color: '#4C8C7A',
      desc: '每天留出专注学习的时间', goal: '每天学习 30~60 分钟',
      tips: ['用番茄钟：专注 25 分钟休息 5 分钟', '一次只学一个主题，手机拿远', '学完合上书试着复述一遍'] },
    { id: 'family_call', name: '联系家人', keys: ['给家人打电话', '联系家人', '陪家人', '给爸妈打电话'], icon: 'heart', color: '#B4657A',
      desc: '别让忙碌冲淡了和家人的联系', goal: '每周至少给家人打 2 次电话',
      tips: ['不用等有大事才联系，聊聊吃饭天气也行', '视频通话比文字更有温度', '记下家人重要的日子'] },
    { id: 'code', name: '编程打卡', keys: ['编程', '写代码', '学编程', '刷题'], icon: 'note', color: '#60798C',
      desc: '每天写一点代码，保持手感', goal: '每天写 30 分钟或完成 1 道题',
      tips: ['先动手写，卡住再查资料', '把今天学到的记成一条笔记', '周末做个小作品巩固一下'] },
    { id: 'handwrite', name: '练字打卡', keys: ['练字', '写字', '书法'], icon: 'note', color: '#8A7D6B',
      desc: '每天写几行，字会越来越好看', goal: '每天练字 10~15 分钟',
      tips: ['先慢下来，把笔画写清楚', '选一本字帖坚持描/临', '坐姿端正，握笔放松'] },
    { id: 'outdoor', name: '户外活动', keys: ['晒太阳', '户外活动', '散步', '户外'], icon: 'sun', color: '#C09358',
      desc: '每天出门晒晒太阳、透透气', goal: '每天户外 20~30 分钟',
      tips: ['上午或傍晚的阳光温和，晒 15 分钟就很好', '散步时放下手机看看远处', '雨天也可以在窗边或阳台待一会'] },
    { id: 'breakfast', name: '按时吃早餐', keys: ['吃早餐', '按时吃早餐', '规律三餐'], icon: 'meal', color: '#C09358',
      desc: '一顿早饭，开启元气满满的一天', goal: '每天 8:30 前吃早餐',
      tips: ['一份蛋白质 + 一份主食 + 一点果蔬', '比如鸡蛋 + 全麦面包 + 牛奶/豆浆', '来不及就带个牛奶加坚果'] },
    { id: 'reduce_sugar', name: '戒糖 / 少喝奶茶', keys: ['戒糖', '控糖', '少喝奶茶', '少喝饮料'], icon: 'water', color: '#0E7490',
      desc: '少一点糖，精神更稳定', goal: '每天含糖饮料 ≤ 1 杯（最好不喝）',
      tips: ['先从全糖改成三分糖或无糖', '想喝甜的先喝一杯白水等 10 分钟', '看配料表：前三位有「糖」的要留意'] },
  ];
  function findCustomModuleTemplate(name) {
    return matchLibraryNote(name, CUSTOM_MODULE_TEMPLATES)[0] || null;
  }

  /* ---------- 自定义模块：本地规则 + 模板库 → 结构化方案 ---------- */
  const CUSTOM_PLAN_CATEGORIES = [
    { key: '宠物', icon: 'heart', color: '#C77BC4',
      keys: ['宠物', '喂猫', '喂狗', '猫粮', '狗粮', '猫砂', '铲猫砂', '铲屎', '遛狗', '遛猫', '毛孩子', '猫', '狗', '喵'] },
    { key: '健康用药', icon: 'pill', color: '#B56B66',
      keys: ['维生素', '保健品', '营养品', '益生菌', '蛋白粉', '钙片', '鱼油', '叶酸', '铁剂', '降压药', '吃药', '服药', '补剂', '药'] },
    { key: '学习', icon: 'note', color: '#4C8C7A',
      keys: ['背单词', '单词打卡', '单词', '英语', '读书', '看书', '阅读', '复习', '背书', '刷题', '自习', '网课', '听力', '背诵', '笔记', '学习', '作业'] },
    { key: '运动', icon: 'fitness', color: '#6B9B6E',
      keys: ['练肩', '练背', '练胸', '练腿', '练臀', '腹肌', '瘦肚子', '肚子', '马甲线', '腹部', '腰', '有氧', '深蹲', '俯卧撑', '跑步', '拉伸', '健身', '运动', '力量', '核心', '手臂', '肩', '背', '胸', '腿', '臀', '臂'] },
    { key: '植物', icon: 'sun', color: '#4C8C7A',
      keys: ['养花', '浇水', '绿植', '植物', '多肉', '盆栽', '施肥', '花草', '花'] },
    { key: '饮食饮水', icon: 'water', color: '#C09358',
      keys: ['喝水', '饮水', '多喝水', '八杯水', '控糖', '减脂', '减肥', '健康饮食', '轻食', '戒糖', '少吃糖', '吃早餐', '按时吃饭', '蔬菜', '吃水果', '水果', '水'] },
    { key: '家务事务', icon: 'check', color: '#60798C',
      keys: ['整理房间', '打扫', '收拾房间', '断舍离', '收纳', '整理', '家务', '洗衣', '洗碗', '拖地', '缴费', '交电费', '交水费', '待办', '收拾', '房间'] },
    { key: '睡眠放松', icon: 'sleep', color: '#7E6FA8',
      keys: ['早睡早起', '早睡', '睡眠', '冥想', '放松', '减压', '呼吸', '午睡', '不熬夜', '熬夜', '睡'] },
  ];

  function detectCustomCategory(text) {
    const t = String(text || '').toLowerCase();
    const all = [];
    CUSTOM_PLAN_CATEGORIES.forEach(cat => cat.keys.forEach(k => all.push({ k: k.toLowerCase(), cat })));
    all.sort((a, b) => b.k.length - a.k.length); // 长关键词优先，避免「背单词」被「背」误判
    for (const item of all) if (t.includes(item.k)) return item.cat;
    return null;
  }

  function parseCustomParams(text) {
    const t = String(text || '');
    const p = { minutes: null, period: '', freq: '', noSugar: false, lactose: false, vegetarian: false, noEquipment: false };
    const mm = t.match(/(\d{1,3})\s*(?:分钟|min)/i);
    if (mm) p.minutes = Math.max(3, Math.min(180, Number(mm[1])));
    if (/早上|早晨|晨间|早餐|空腹/.test(t)) p.period = '早上';
    else if (/中午|午餐|午间/.test(t)) p.period = '中午';
    else if (/晚上|晚间|睡前|夜间|晚餐/.test(t)) p.period = '晚上';
    if (/每天|每日|天天/.test(t)) p.freq = '每天';
    else if (/每周/.test(t)) p.freq = '每周';
    if (/不吃糖|戒糖|控糖|少糖|无糖|少喝奶茶|不喝饮料|减脂|减肥/.test(t)) p.noSugar = true;
    if (/乳糖不耐|乳糖/.test(t)) p.lactose = true;
    if (/素食|吃素|不吃肉/.test(t)) p.vegetarian = true;
    if (/无器械|没器械|徒手|没有器械/.test(t)) p.noEquipment = true;
    return p;
  }

  function customPlanSport(ctx) {
    const { text, params } = ctx;
    const min = params.minutes || 20;
    let focusKey = 'full';
    if (/肩/.test(text)) focusKey = '肩';
    else if (/手臂|臂|二头|三头|拜拜肉/.test(text)) focusKey = '臂';
    else if (/胸/.test(text)) focusKey = '胸';
    else if (/背|划船|引体/.test(text)) focusKey = '背';
    else if (/臀|翘臀/.test(text)) focusKey = '臀';
    else if (/腿|深蹲|下肢/.test(text)) focusKey = '腿';
    else if (/核心|腹|肚|腰|马甲线/.test(text)) focusKey = '核心';
    else if (/心肺|有氧|跑步|跳绳|燃脂/.test(text)) focusKey = '心肺';
    else if (/拉伸|放松|恢复/.test(text)) focusKey = '恢复';

    let pool = FITNESS_LIBRARY.filter(ex => {
      if (focusKey === 'full') return ['胸', '背', '核心', '腿', '臀'].includes(ex.group);
      return ex.group === focusKey;
    });
    if (params.noEquipment) pool = pool.filter(ex => !EQUIPMENT_NEEDS[ex.id]);
    // 徒手动作优先，保证新手可用
    pool.sort((a, b) => (EQUIPMENT_NEEDS[a.id] ? 1 : 0) - (EQUIPMENT_NEEDS[b.id] ? 1 : 0));
    if (pool.length < 3) pool = FITNESS_LIBRARY.filter(ex => !(params.noEquipment && EQUIPMENT_NEEDS[ex.id]));
    const count = min <= 15 ? 3 : 4;
    const chosen = pool.slice(0, count);
    const focusLabel = focusKey === 'full' ? '全身' : focusKey;
    const tips = chosen.slice(0, 4).map(ex => ({
      title: ex.name,
      durationOrAmount: ex.reps,
      keyPoint: (ex.cues || []).join('，') || '动作放慢，保持呼吸均匀',
    }));
    while (tips.length < 3) {
      tips.push({ title: '热身与拉伸', durationOrAmount: '各 3~5 分钟', keyPoint: '练前动态热身，练后静态拉伸' });
    }
    const restPool = pool.filter(ex => !chosen.includes(ex));
    const altExercises = restPool.slice(0, 3);
    const alts = [
      {
        title: '换一组动作',
        desc: '如果上面的动作太难或做腻了，换成下面这组：' + altExercises.map(e => e.name).join('、'),
        tips: altExercises.slice(0, 3).map(ex => ({ title: ex.name, durationOrAmount: ex.reps, keyPoint: (ex.cues || []).join('，') })),
      },
      {
        title: '缩短版（10 分钟）',
        desc: '时间不够时只做前两个动作，各 2 组也能保持训练习惯。',
        tips: chosen.slice(0, 2).map(ex => ({ title: ex.name, durationOrAmount: '2 组 × ' + ex.reps, keyPoint: (ex.cues || [])[0] || '动作标准优先' })),
      },
    ];
    const altLines = chosen.flatMap(ex => (ex.alt || []).map(a => `${ex.name} → ${a.c} 时可换「${a.n}」(${a.p})`));
    return {
      cardConclusion: `今天练「${focusLabel}」${min} 分钟：${chosen.map(e => e.name).join('、')}`,
      cardReason: '选 3~4 个新手友好动作，动作标准比数量更重要',
      dailyTips: tips,
      safetyTips: [
        '运动前先热身 5 分钟；出现关节刺痛、头晕或明显酸痛时立即停练，别硬撑',
        '动作以不引起疼痛为前提，每组之间休息 30~60 秒；有旧伤或基础疾病请先咨询医生',
        params.noEquipment ? '已按「无器械」条件筛选：只保留徒手动作' : '没有器械也能做，后续可逐步增加难度',
      ],
      details: [
        { heading: '动作安排', items: chosen.map(ex => `${ex.name} · ${ex.reps}：${(ex.cues || []).join('；')}`) },
        { heading: '训练节奏', items: [`总时长约 ${min} 分钟，每个动作 2~3 组，组间休息 30~60 秒`, '先做复合动作，最后做小肌群或拉伸', '练完喝点水，当晚保证睡眠'] },
        { heading: '替代动作', items: altLines.length ? altLines : ['动作不适时降低幅度或减少次数即可'] },
      ],
      alternatives: alts,
      tasks: chosen.map(ex => ({
        title: ex.name,
        desc: (ex.cues || []).join('；'),
        amountOrDuration: ex.reps,
        tips: (ex.cues || [])[0] || '动作标准优先，保持呼吸均匀',
        alternatives: (ex.alt || []).map(a => `${a.c} → 换「${a.n}」(${a.p})`),
      })),
      metrics: {
        items: [
          { label: '训练部位', value: /瘦|减脂/.test(text) ? focusLabel + ' · 减脂方向' : focusLabel },
          { label: '预计时长', value: `${min} 分钟` },
          { label: '动作数', value: `${chosen.length} 个` },
        ],
        dailyTarget: chosen.length, unit: '个动作', track: 'tasks',
      },
      recordFields: { placeholder: `如：${focusLabel}训练 ${min} 分钟，完成 ${chosen.slice(0, 2).map(e => e.name).join('、')}` },
    };
  }

  function customPlanPet(ctx) {
    const { text } = ctx;
    const isDog = /狗|遛/.test(text) && !/猫/.test(text);
    const animal = isDog ? '狗狗' : (/猫|喵/.test(text) ? '猫咪' : '毛孩子');
    return {
      cardConclusion: `今天照顾${animal}：${isDog ? '喂狗粮' : '喂猫粮'} + 换清水 + ${isDog ? '遛一圈/清理排泄' : '铲猫砂'}，并观察精神状态`,
      cardReason: '规律喂食、干净饮水是宠物健康最基本也最重要的事',
      dailyTips: [
        { title: isDog ? '定时喂狗粮' : '定时喂猫粮', durationOrAmount: '早晚各 1 次 · 按包装建议量', keyPoint: '用专用猫粮/狗粮，别喂人吃的饭菜和零食' },
        { title: '换清水', durationOrAmount: '每天 1 次', keyPoint: '水碗洗净再倒新水，放在安静阴凉处' },
        isDog
          ? { title: '遛狗 / 清理排泄', durationOrAmount: '20~30 分钟 · 每天', keyPoint: '牵好绳，带拾便袋，回家擦擦爪子' }
          : { title: '铲猫砂 / 清理猫砂盆', durationOrAmount: '每天 1~2 次', keyPoint: '及时清掉结团，保持猫砂盆干爽' },
        { title: '观察状态', durationOrAmount: '1 分钟', keyPoint: '看食欲、精神和排便，有异常早处理' },
      ],
      tasks: [
        { title: isDog ? '定时喂狗粮' : '定时喂猫粮', desc: '按包装建议量定时喂，食盆先洗净；别喂人吃的饭菜和零食', amountOrDuration: '早晚各 1 次', tips: '用专用猫粮/狗粮，零食不超过每日总量 10%', alternatives: ['用定时喂食器辅助出粮，但仍要检查状态'] },
        { title: '换清水并洗水碗', desc: '倒掉旧水，水碗洗净后加新鲜清水，放在安静阴凉处', amountOrDuration: '每天 1 次 · 2 分钟', tips: '夏天或湿粮旁可多放一个水碗', alternatives: ['加一个流动饮水机'] },
        isDog
          ? { title: '遛狗 / 清理排泄', desc: '牵好绳出门 20~30 分钟，带拾便袋清理，回家擦爪子', amountOrDuration: '20~30 分钟', tips: '避开高温时段和车流', alternatives: ['雨天改室内嗅闻游戏 + 阳台速战速决'] }
          : { title: '铲猫砂 / 清理猫砂盆', desc: '及时铲掉结团和粪便，保持猫砂盆干爽；每月彻底清洗换砂', amountOrDuration: '每天 1~2 次 · 5 分钟', tips: '猫砂盆数量建议 N+1，远离食盆水碗', alternatives: ['换豆腐砂/混合砂减少带出'] },
        { title: '观察精神、食欲与排便', desc: '看今天吃粮量、喝水、便便和活动状态；异常记一笔', amountOrDuration: '1 分钟', tips: '连续 2 天不吃、呕吐多次或便血及时联系兽医', alternatives: ['每周称一次体重记录'] },
      ],
      safetyTips: [
        '禁止喂巧克力、洋葱、葡萄/葡萄干、木糖醇、高盐高油食物，也别喂牛奶（易腹泻）',
        '食盆和水碗每天清洗；猫砂/垫料勤换，保持环境干净通风',
        '若出现呕吐、腹泻、精神萎靡超过 1 天，或误食上述禁忌食物，请及时联系兽医'
      ],
      details: [
        { heading: '喂食要点', items: ['按包装建议的体重对应量喂，不随意加餐', '换粮要 7 天左右逐步混合过渡', '零食不超过每日总量的 10%'] },
        { heading: '清洁清单', items: ['水碗/食盆每天清洗', isDog ? '出门回家擦脚、定期梳毛' : '猫砂盆每天铲、每月彻底清洗换砂', '定期驱虫和疫苗按兽医建议进行'] },
        { heading: '需要就医的信号', items: ['连续 2 天不吃东西或呕吐多次', '便便带血、黑便或腹泻不止', '呼吸急促、精神沉郁、躲起来不出来'] },
      ],
      alternatives: [
        { title: '自动喂食器辅助', desc: '上班忙可以用定时喂食器，但每天仍要亲自看一眼状态。', tips: [{ title: '检查出粮', durationOrAmount: '早晚各 1 次', keyPoint: '确认喂食器正常出粮、水箱充足' }, { title: '亲手互动', durationOrAmount: '10 分钟', keyPoint: '陪玩/摸摸，观察精神状态' }] },
        { title: '湿粮/主食罐换换口味', desc: '在干粮之外偶尔加一点主食湿粮，记得多补水。', tips: [{ title: '湿粮喂食', durationOrAmount: '每天 1 小份', keyPoint: '选主食罐而非零食罐，吃不完及时冷藏' }, { title: '补水', durationOrAmount: '随时', keyPoint: '湿粮碗旁放新鲜清水' }] },
      ],
      recordFields: { placeholder: `如：喂了${animal}粮，换了清水，${isDog ? '遛了 20 分钟' : '铲屎一次'}` },
    };
  }

  function customPlanSmallPet(ctx) {
    const { text } = ctx;
    const species = /兔子|兔兔/.test(text) ? '兔子'
      : /豚鼠|荷兰猪/.test(text) ? '豚鼠'
      : /龙猫/.test(text) ? '龙猫'
      : /鹦鹉|小鸟|鸟/.test(text) ? '小鸟'
      : /乌龟|龟/.test(text) ? '乌龟'
      : /刺猬/.test(text) ? '刺猬'
      : /鱼/.test(text) ? '小鱼'
      : '仓鼠';
    const isHamster = species === '仓鼠';
    const cageWord = species === '小鱼' ? '鱼缸' : (/乌龟/.test(species) ? '饲养箱' : '笼子');
    const bedName = isHamster ? '无尘垫料' : (species === '小鱼' ? '晾过的水与过滤棉' : (species === '乌龟' ? '浅水与晒台' : '干草/垫料'));
    const locomotion = isHamster ? '跑轮（直径 ≥ 20cm，避免脊椎弯曲）+ 躲避屋' : (species === '小鱼' ? '过滤与增氧设备 + 躲藏水草/陶罐' : `${cageWord}内的跳台/躲避屋/啃咬玩具`);
    const food = isHamster ? '仓鼠粮 + 少量洗净蔬果（如西兰花/胡萝卜小片）'
      : species === '兔子' ? '提摩西草为主 + 兔粮 + 干净饮水'
      : species === '豚鼠' ? '提摩西草 + 豚鼠粮 + 维生素C蔬果'
      : species === '龙猫' ? '提摩西草 + 龙猫粮'
      : species === '小鸟' ? '专用鸟粮 + 清洁饮水 + 少量蔬果'
      : species === '乌龟' ? '专用龟粮 + 少量鱼虾（按品种调整）'
      : species === '刺猬' ? '专用刺猬粮/猫粮少量 + 清水'
      : '专用鱼食少量多次';
    const forbidden = (isHamster || species === '兔子' || species === '豚鼠' || species === '龙猫')
      ? '严禁巧克力、洋葱、大蒜、柑橘类、高盐高糖零食、人类加工食品；' + (isHamster ? '不要喂柑橘/杏仁/桃核，坚果只给极少量无盐原味' : '兔/豚鼠/龙猫以干草为主，勿喂大量淀粉和甜食')
      : (species === '小鸟' ? '严禁牛油果、巧克力、咖啡、酒精、高盐食物，笼内不放会被咬碎的塑料' : '不要喂人类加工食品和含盐零食，具体禁忌以兽医建议为准');
    const tasks = [
      { title: `选位置并布置${cageWord}`, desc: `${species}${cageWord}放在安静、通风、无直射暴晒处，远离空调直吹和噪音；${isHamster ? '单养避免打架，笼底面积尽量 ≥ 0.5㎡' : '确保稳固、防逃逸'}`, amountOrDuration: '10 分钟', tips: '底下垫防水垫，插座电线全部远离', alternatives: ['用整理箱改造平替笼，注意打孔通风'] },
      { title: `铺设${bedName}`, desc: isHamster ? '铺 5~8cm 无尘纸棉/木屑垫料，轻轻压实一半、留一半让它刨挖做窝' : `按${species}习性铺好底部：${species === '兔子' ? '漏粪板加脚垫，铺干草' : species === '小鱼' ? '鱼缸洗净晾水，铺底砂并开启过滤' : '铺干爽垫料/干草，保持干燥'}`, amountOrDuration: '10 分钟', tips: isHamster ? '避开松木/雪松香型木屑和粉尘大的猫砂' : '垫料潮湿及时更换，避免发霉', alternatives: ['先铺半笼，慢慢补满'] },
      { title: `安装${locomotion}`, desc: isHamster ? '放好跑轮（直径 ≥ 20cm）、水壶、食盆、躲避屋；水壶挂稳检查不漏水' : `放好水盆/水壶、食盆、躲避处，固定好${locomotion}`, amountOrDuration: '10 分钟', tips: '水壶嘴对准饮水区，食盆放固定角落', alternatives: ['用陶瓷小碟当食盆更稳'] },
      { title: '布置躲藏与丰容', desc: isHamster ? '放纸筒/小屋/隧道，撕一些纸棉做窝；可把少量干粮藏在角落做觅食丰容' : `增加躲避屋、啃咬/探索玩具，让${species}有安全感和活动空间`, amountOrDuration: '8 分钟', tips: '不要一次塞满，留出跑动空间', alternatives: ['用洗净的纸盒做临时躲避屋'] },
      { title: '安全检查与食物准备', desc: `清理${cageWord}周边尖锐物和缝隙；准备${food}，饮水用晾过的凉白开`, amountOrDuration: '5 分钟', tips: forbidden, alternatives: ['先把主食和饮水备好，丰容下次再加'] },
    ];
    return {
      cardConclusion: `${species}${cageWord}布置方案：先选位置 → 铺${bedName} → 装${locomotion} → 加躲避丰容 → 安全检查与备粮`,
      cardReason: `${species}的环境重点是安全通风、合适的${bedName}和躲避空间；不要用“喂猫狗”的方案套用`,
      tasks,
      dailyTips: tasks.map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.desc })),
      safetyTips: [
        forbidden,
        isHamster ? '仓鼠独居，不要合笼；跑轮直径不足会让脊椎弯曲；笼底面积尽量 ≥ 0.5㎡，别用刺激性香型木屑/粉尘垫料' : '空间大小和温湿度需符合该物种习性，避免直射暴晒和穿堂风',
        '布置时先移开动物再整理，整理完洗手；若出现拒食、腹泻、精神萎靡或呼吸异常，及时联系异宠兽医',
      ],
      details: [
        { heading: '🎯 布置目标', items: [`给${species}一个安全、通风、有躲避和运动空间的${cageWord}`, `核心清单：合适${cageWord}、${bedName}、${locomotion}、饮水、食盆、躲避屋`] },
        { heading: '🧰 材料与摆放', items: [`${bedName}：${isHamster ? '无尘纸棉/木屑 5~8cm' : '按物种准备'}`, `设备：${locomotion}`, '位置：通风避光、远离噪音与电线', '饮水：凉白开，水壶/水碗每天检查'] },
        { heading: '❓ 检查提问', items: ['笼子有没有尖锐边缘、缝隙卡脚？', '跑轮/设备尺寸适合它吗？', '食物和饮水是否新鲜、位置固定？'] },
        { heading: '⚠️ 避坑清单', items: [forbidden, '不要用猫砂/香味木屑/棉花做仓鼠垫料', '刚布置好先观察半天，别频繁打扰'] },
      ],
      alternatives: [
        { title: '预算改造版', desc: '用大号整理箱 + 打孔通风 + 纸棉垫料，成本更低空间更大。', tips: [{ title: '整理箱改造', durationOrAmount: '20 分钟', keyPoint: '打孔通风、盖子扣牢防逃逸' }] },
        { title: '快速清洁版', desc: '今天只做局部换垫料和清洗水壶食盆。', tips: [{ title: '局部清洁', durationOrAmount: '10 分钟', keyPoint: '换脏垫料、洗水壶食盆、补粮补水' }] },
      ],
      metrics: { items: [{ label: '对象', value: species }, { label: '总时长', value: '约 40 分钟' }, { label: '重点', value: '安全通风 · 垫料 · 跑轮/躲避' }], dailyTarget: 5, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：给${species}${cageWord}换了垫料、清洗水壶，布置了躲避屋…` },
    };
  }

  function customPlanMedicine(ctx) {
    const { text, params } = ctx;
    const period = params.period || '固定时间';
    return {
      cardConclusion: `今天按时服用：${params.period ? params.period + ' ' : ''}按说明剂量用温水送服，别漏也别加量`,
      cardReason: '固定时间 + 按剂量服用，才能稳定起效并减少肠胃不适',
      dailyTips: [
        { title: '固定时间', durationOrAmount: `${period}${params.freq === '每天' ? ' · 每天' : ' · 每天同一时间'}`, keyPoint: '设个闹钟提醒，用温水送服' },
        { title: '核对剂量与方式', durationOrAmount: '按说明书/医嘱', keyPoint: /维生素|钙|鱼油|益生菌|补剂/.test(text) ? '脂溶性维生素（如 D、E）随餐或餐后吃吸收更好' : '餐后服用可减少胃部刺激，特殊要求以医嘱为准' },
        { title: '漏服怎么办', durationOrAmount: '想起来时先看间隔', keyPoint: '刚过时间不久可以补；接近下一次就跳过，千万别一次吃双倍' },
        { title: '观察身体反应', durationOrAmount: '持续留意', keyPoint: '皮疹、恶心、胃痛等不适先停用并咨询医生/药师' },
      ],
      safetyTips: [
        '处方药严格遵医嘱，不要自行加量、减量或停药；保健品不能替代药物',
        '出现过敏反应（皮疹、面部/喉咙肿胀、呼吸困难）立即停用并就医',
        '不要同时叠加吃多种含相同成分的补充剂；孕期、哺乳期或慢性病患者先咨询医生'
      ],
      details: [
        { heading: '服用要点', items: ['按说明书或医嘱的剂量和时间服用', '温水送服，避免用浓茶、咖啡、牛奶送服（特殊说明除外）', '避免多种同类补剂叠加，看清成分表'] },
        { heading: '漏服原则', items: ['想起时若离下次服药时间还很远，可补服一次', '若已接近下次服药时间，直接跳过这一次', '不要一次吃双倍剂量'] },
        { heading: '需要停药/就医的情况', items: ['皮疹、瘙痒、面部或喉咙肿胀、呼吸困难', '持续恶心、呕吐、腹痛或黑便', '症状加重或出现说明书标注的不良反应'] },
      ],
      alternatives: [
        { title: '随餐服用', desc: '如果空腹容易胃不舒服，可以改到早餐/晚餐后立刻吃。', tips: [{ title: '餐后立即服用', durationOrAmount: '早餐后 / 晚餐后', keyPoint: '减少胃部刺激，也更容易记住' }] },
        { title: '用药盒分装', desc: '一周药盒按天分好，放在显眼位置，漏服会少很多。', tips: [{ title: '每晚分装', durationOrAmount: '周日晚上 5 分钟', keyPoint: '把一周的药按早/晚放好，吃完划掉' }] },
      ],
      recordFields: { placeholder: `如：${params.period || '早餐后'}已服用维生素 D3 1 粒` },
    };
  }

  function customPlanStudy(ctx) {
    const { text, params } = ctx;
    const min = params.minutes || 20;
    const t1 = Math.max(3, Math.round(min * 0.3));
    const t2 = Math.max(3, Math.round(min * 0.45));
    const t3 = Math.max(2, min - t1 - t2);
    const isWord = /单词|英语|词汇/.test(text);
    return {
      cardConclusion: `${params.freq === '每周' ? '本周' : '今天'}先学 ${min} 分钟：先复习旧内容，再学新内容，最后合上书自测`,
      cardReason: '少量高频 + 先回忆后学习，记忆最牢、也最不容易放弃',
      dailyTips: [
        { title: '先复习旧内容', durationOrAmount: `${t1} 分钟`, keyPoint: '快速过一遍上次学的内容，想不起来的做个标记' },
        { title: '学新内容', durationOrAmount: `${t2} 分钟`, keyPoint: isWord ? '新词先看发音和例句，别只抄写' : '一小段一小段地学，别贪多' },
        { title: '合上书自测', durationOrAmount: `${t3} 分钟`, keyPoint: '尝试回忆或复述，卡住的地方再看一眼' },
        { title: '标记明日复习', durationOrAmount: '1 分钟', keyPoint: '把没记住的记下来，明天优先复习' },
      ],
      safetyTips: [
        '每学习 20~30 分钟就起身活动、远眺 20 秒，保护眼睛和颈椎',
        '别熬夜硬背，睡够觉记忆才会巩固；内容适量，重点是坚持'
      ],
      details: [
        { heading: '学习步骤', items: [`复习旧内容 ${t1} 分钟 → 学新内容 ${t2} 分钟 → 自测 ${t3} 分钟`, '用主动回忆（合书复述）代替反复看', '今天的难点写在最后，明天先复习'] },
        { heading: '间隔复习安排', items: ['学完当天晚上过一遍', '隔 1 天、3 天、7 天各复习一次', '每次优先复习上次卡住的地方'] },
        { heading: '环境建议', items: ['手机放远或开专注模式', '固定时间、固定地点，形成习惯', '准备纸笔随时记下卡壳点'] },
      ],
      alternatives: [
        { title: '换成听力/音频', desc: '走路、通勤或做家务时听 10 分钟配套音频，同样有效。', tips: [{ title: '听音频跟读', durationOrAmount: '10 分钟', keyPoint: '听懂大意 > 每个词都听清' }, { title: '跟读 3 句', durationOrAmount: '3 分钟', keyPoint: '挑 3 句大声跟读，练发音' }] },
        { title: '换成卡片/闪卡', desc: '用纸质卡片或 App 闪卡，利用零碎时间过几轮。', tips: [{ title: '闪卡快刷', durationOrAmount: '10 分钟', keyPoint: '看正面想反面，会的放一边、不会的放另一边' }, { title: '只刷错卡', durationOrAmount: '5 分钟', keyPoint: '睡前只复习不会的那几张' }] },
      ],
      recordFields: { placeholder: `如：学习了 ${min} 分钟，${isWord ? '背了 20 个新词、复习 30 个旧词' : '完成了今天的学习内容'}` },
    };
  }

  function customPlanPlant(ctx) {
    return {
      cardConclusion: '今天检查植物土壤干湿：干了再浇透，别让盆里积水',
      cardReason: '「见干见湿、浇则浇透」比每天浇一点更不容易烂根',
      dailyTips: [
        { title: '摸土判断干湿', durationOrAmount: '1 分钟', keyPoint: '手指插入土 2~3cm，发干再浇，还湿就等明天' },
        { title: '正确浇水', durationOrAmount: '浇到盆底出水', keyPoint: '沿盆边慢慢浇透，不要只湿表面' },
        { title: '避开正午', durationOrAmount: '早晨或傍晚更好', keyPoint: '中午阳光强，浇水易伤根，叶片也别沾水暴晒' },
        { title: '清理黄叶', durationOrAmount: '2 分钟', keyPoint: '枯黄叶片及时剪掉，保持通风' },
      ],
      safetyTips: [
        '忌积水：托盘里的水及时倒掉，大多数烂根都是浇太多造成的',
        '避免长期暴晒或放在不通风的阴暗角落；施肥宁淡勿浓，新买/刚换盆先缓一周',
        '部分植物对宠物有毒（如百合、绿萝）——家里有猫狗请放在够不到的地方'
      ],
      details: [
        { heading: '浇水判断', items: ['常见绿植（绿萝、吊兰）：土表干了再浇透', '多肉/仙人掌：土完全干透再浇，宁干勿湿', '喜湿植物：保持土微湿但不积水'] },
        { heading: '光照与通风', items: ['喜光植物放窗边散射光处，避免正午暴晒', '定期开窗通风，减少病虫害', '每 1~2 周转一下花盆让受光均匀'] },
        { heading: '常见问题', items: ['叶片发黄发软 → 多半浇水过多', '叶尖干枯 → 空气太干或缺水', '盆土有异味/小飞虫 → 减少浇水、松土通风'] },
      ],
      alternatives: [
        { title: '用土壤湿度计', desc: '不确定干湿时，用湿度计测一下最省心。', tips: [{ title: '插入测湿', durationOrAmount: '1 分钟', keyPoint: '读数偏干再浇，别只看表面' }] },
        { title: '移到散射光处', desc: '叶片蔫了或发黄，先挪到明亮通风但没直晒的位置缓一缓。', tips: [{ title: '调整位置', durationOrAmount: '5 分钟', keyPoint: '远离空调出风口和暖气' }] },
      ],
      recordFields: { placeholder: '如：绿萝浇透水一次，剪掉 2 片黄叶' },
    };
  }

  function customPlanDiet(ctx, isWater) {
    const { text, params } = ctx;
    if (isWater) {
      return {
        cardConclusion: '今天分时段喝够水：起床后、上午、下午、傍晚各一杯，小口慢饮',
        cardReason: '少量多次比一次性猛灌更容易被身体吸收',
        dailyTips: [
          { title: '起床后一杯', durationOrAmount: '200~300ml 温水', keyPoint: '洗漱后慢慢喝，唤醒身体' },
          { title: '上午 / 下午各补', durationOrAmount: '各 1~2 杯（每杯 200ml）', keyPoint: '工作学习间隙顺手喝，别等口渴' },
          { title: '运动后补水', durationOrAmount: '小口多次', keyPoint: '出汗多可补点淡盐水或电解质水' },
          { title: '睡前 1 小时少喝', durationOrAmount: '半杯以内', keyPoint: '避免半夜起夜影响睡眠' },
        ],
        safetyTips: [
          '不要一次猛灌大量白水；心肾功能异常、需限水人群请遵医嘱',
          '尿色淡黄说明喝得差不多，深黄要补、无色透明可能喝多了',
          params.noSugar ? '已按「控糖」要求：只喝白水/无糖茶，不喝含糖饮料' : '含糖饮料和奶茶不算「有效补水」，尽量少喝'
        ],
        details: [
          { heading: '一天饮水参考', items: ['一般成年人每天 1500~1700ml（含汤和水果）', '天热、运动、出汗多时适当增加', '每杯约 200ml，分 6~8 次喝完'] },
          { heading: '小技巧', items: ['桌上放个水杯，看到就喝一口', '用手机提醒或打卡记录杯数', '不爱喝白水可以加几片柠檬或泡淡茶'] },
        ],
        alternatives: [
          { title: '泡淡茶 / 柠檬水', desc: '不爱喝白水，可以换淡茶、柠檬水或无糖气泡水。', tips: [{ title: '淡茶', durationOrAmount: '1 杯', keyPoint: '别泡太浓，下午晚些少喝以免影响睡眠' }, { title: '柠檬水', durationOrAmount: '1 杯', keyPoint: '一两片柠檬即可，不加糖' }] },
          { title: '用打卡杯计量', desc: '买一个带刻度的水杯，目标更直观。', tips: [{ title: '按刻度喝', durationOrAmount: '每天 7~8 杯', keyPoint: '每喝完一杯就记一次，完成感更强' }] },
        ],
        recordFields: { placeholder: '如：今天喝水 6 杯（约 1500ml）' },
      };
    }
    const sugarLine = params.noSugar ? '按「控糖/减脂」要求：全天不喝含糖饮料' : '想喝甜的改成无糖茶或气泡水';
    const lactoseLine = params.lactose ? '已按「乳糖不耐」排除乳制品：牛奶换成无乳糖牛奶/豆浆/燕麦奶，酸奶选无乳糖款，奶酪少量慎选' : '乳糖不耐可把牛奶换成无糖豆浆或燕麦奶';
    const vegLine = params.vegetarian ? '素食可用豆腐、豆干、鸡蛋等补充蛋白质' : (params.lactose ? '每餐一份优质蛋白：鸡蛋、鱼、鸡胸肉、豆腐、豆浆（避开牛奶/奶酪）' : '每餐都保证一份优质蛋白（蛋、奶、鱼、瘦肉、豆制品）');
    const dairyLine = params.lactose ? '已排除乳制品：豆浆/燕麦奶/无乳糖奶替代牛奶' : '奶制品可选无糖酸奶或低脂牛奶';
    return {
      cardConclusion: `今天按「少糖少油 + 多蛋白多蔬菜」来吃${params.lactose ? '（已排除乳制品）' : ''}：每餐半盘菜、一掌心蛋白、主食减半`,
      cardReason: '控制精制糖和主食量、保证蛋白质和蔬菜，比单纯饿肚子更持久' + (params.lactose ? '；已按你的「乳糖不耐」替换乳制品' : ''),
      dailyTips: [
        { title: '每餐一份蛋白质', durationOrAmount: '约一掌心', keyPoint: vegLine },
        { title: '蔬菜占半盘', durationOrAmount: '每餐 300~500g 全天', keyPoint: '优先清炒/蒸煮，少油少芡汁' },
        { title: '主食减半或换杂粮', durationOrAmount: '约一拳头', keyPoint: '白米饭换成杂粮饭、玉米、红薯更好' },
        { title: '戒掉含糖饮料', durationOrAmount: '全天', keyPoint: sugarLine },
      ],
      tasks: [
        { title: '早餐：蛋白 + 主食 + 果蔬', desc: params.lactose ? '水煮蛋 1~2 个 + 全麦面包/燕麦 + 无糖豆浆（不喝牛奶）' : '水煮蛋 1~2 个 + 全麦面包/燕麦 + 牛奶或无糖豆浆', amountOrDuration: '早餐 · 约 400 千卡', tips: '吃七分饱，慢慢吃', alternatives: [params.lactose ? '无乳糖牛奶 + 鸡蛋' : '酸奶 + 鸡蛋'] },
        { title: '午餐：一掌心蛋白 + 两份蔬菜 + 半份主食', desc: (params.vegetarian ? '豆腐/豆干/鸡蛋' : '鸡胸肉/鱼/瘦肉') + ' + 西兰花/青菜 + 半份杂粮饭', amountOrDuration: '午餐 · 约 550~650 千卡', tips: '外卖选蒸煮炖，少油炸和重酱汁', alternatives: [params.lactose ? '牛奶换豆浆（避开奶油浓汤）' : '主食换玉米/红薯'] },
        { title: '晚餐：清淡高蛋白 + 蔬菜', desc: '清蒸鱼/豆腐 + 时蔬 + 少量主食；睡前 2 小时不进食', amountOrDuration: '晚餐 · 约 400~500 千卡', tips: '七分饱，少油少盐', alternatives: ['番茄豆腐菌菇汤 + 鸡丝沙拉'] },
        { title: '避开含糖饮料与乳制品陷阱', desc: params.lactose ? '奶茶/拿铁/奶油蛋糕含乳制品需避开；饮料选白水或无糖茶' : '奶茶、果汁、含糖饮料是隐形糖大户', amountOrDuration: '全天', tips: lactoseLine, alternatives: [dairyLine] },
      ],
      safetyTips: [
        '不要极端节食或跳过正餐，容易反弹和暴食；有糖尿病、孕期、慢性病请遵医嘱饮食',
        lactoseLine,
        '饮食调整循序渐进，出现头晕、乏力、心慌等不适及时恢复正常饮食并就医'
      ],
      details: [
        { heading: '一日参考搭配', items: [params.lactose ? '早餐：鸡蛋 1 个 + 全麦面包/燕麦 + 无糖豆浆（避开牛奶）' : '早餐：鸡蛋 1 个 + 全麦面包/燕麦 + 豆浆或牛奶', '午餐：鸡胸肉/鱼/瘦肉一掌心 + 两份蔬菜 + 半份米饭', '晚餐：清淡为主，豆腐/鸡蛋/鱼肉 + 蔬菜，主食少量；睡前 2 小时不进食', lactoseLine] },
        { heading: '避坑清单', items: ['奶茶、果汁、含糖饮料是隐形糖大户', '油炸、加工零食、酱料热量高，尽量少碰', params.lactose ? '乳制品避坑：牛奶、拿铁、奶油汤、芝士蛋糕、普通酸奶' : '细嚼慢咽，每餐 20 分钟以上'] },
        { heading: '遇到嘴馋时', items: ['先喝一杯水等 10 分钟', params.lactose ? '备一些低糖水果、坚果（一小把）或无乳糖酸奶当零食' : '备一些低糖水果、坚果（一小把）或无糖酸奶当零食'] },
      ],
      metrics: {
        items: [
          { label: '每日热量', value: '约 1400~1600 千卡' },
          { label: '蛋白质', value: '每餐一掌心（约 60~90g/天）' },
          { label: '乳制品', value: params.lactose ? '已排除 · 豆浆/无乳糖奶替代' : '按需选择' },
        ],
        dailyTarget: 4, unit: '项任务', track: 'tasks',
      },
      alternatives: [
        { title: '更轻松的 80/20 法', desc: '不追求每顿完美，八成清淡健康，两成留给喜欢的食物。', tips: [{ title: '80% 健康', durationOrAmount: '大部分正餐', keyPoint: '蔬菜 + 蛋白 + 适量主食' }, { title: '20% 享受', durationOrAmount: '每周 2~3 次小份', keyPoint: '想吃就吃一小份，不内疚' }] },
        { title: '换一份杂粮主食', desc: '把白米饭/面条换成玉米、红薯、杂粮饭，饱腹感更强。', tips: [{ title: '杂粮替换', durationOrAmount: '每餐 1 份', keyPoint: '占主食一半即可，循序渐进' }] },
      ],
      recordFields: { placeholder: '如：早餐鸡蛋+牛奶，午餐少油七分饱，全天无含糖饮料' },
    };
  }

  function customPlanChores(ctx) {
    const { text, params } = ctx;
    const min = params.minutes || 15;
    if (/照片|相册|图片/.test(text)) {
      return {
        cardConclusion: '今天整理手机照片：先按年份/相册过一遍，删模糊重复的，再备份重要的',
        cardReason: '重复和模糊照片占空间最多，先删这些最省时间',
        dailyTips: [
          { title: '选定一个相册/年份', durationOrAmount: '2 分钟', keyPoint: '别一次整理全部，先挑最近一年或一个相册' },
          { title: '删模糊与重复', durationOrAmount: '10 分钟', keyPoint: '连拍重复的留最清楚的 1 张，截图和误拍直接删' },
          { title: '建相册归类', durationOrAmount: '5 分钟', keyPoint: '按事件/人物建相册，方便以后找' },
          { title: '备份重要照片', durationOrAmount: '5 分钟', keyPoint: '选家人合影、旅行等重要照片备份到云端或电脑' },
        ],
        tasks: [
          { title: '选定一个相册/年份', desc: '选最近一年或某个相册开始整理', amountOrDuration: '2 分钟', tips: '先小范围，完成感更强', alternatives: ['只整理截图文件夹'] },
          { title: '删除模糊、重复、误拍照片', desc: '连拍留最清楚的一张，截图和误拍删掉', amountOrDuration: '10 分钟', tips: '拿不准的先留着，别纠结', alternatives: ['只删截图和视频截图'] },
          { title: '建相册并备份重要照片', desc: '按事件/人物建相册，重要照片备份', amountOrDuration: '8 分钟', tips: '家人合影、证件照优先备份', alternatives: ['先备份到电脑，以后再分类'] },
        ],
        safetyTips: [
          '删除前确认重要照片已有备份，清空「最近删除」后无法恢复',
          '重要证件照片不要随意发到公开网络，备份注意隐私',
          '云端备份注意账号安全和空间费用，定期检查是否备份成功'
        ],
        details: [
          { heading: '整理步骤', items: ['第 1 步：选一个相册/年份', '第 2 步：连拍留 1 张，删模糊、重复、误拍', '第 3 步：按事件建相册，给重要照片打星标', '第 4 步：备份到云端或电脑'] },
          { heading: '省时技巧', items: ['利用手机自带的「重复项目」「模糊照片」检测', '每天只整理 10~15 分钟一个相册', '先整理截图和视频缩略图这些最占空间又不重要的'] },
        ],
        alternatives: [
          { title: '只删截图 5 分钟版', desc: '没时间就只清截图和录屏。', tips: [{ title: '清理截图', durationOrAmount: '5 分钟', keyPoint: '把没用的截图和录屏删掉' }] },
          { title: '先备份再整理', desc: '先把重要照片备份，再放心清理。', tips: [{ title: '一键备份', durationOrAmount: '10 分钟', keyPoint: '开启云相册或拷到电脑' }] },
        ],
        metrics: { items: [{ label: '今日目标', value: '整理 1 个相册' }, { label: '预计时长', value: `${min} 分钟` }, { label: '重点', value: '删重复 + 备份重要' }], dailyTarget: 3, unit: '项任务', track: 'tasks' },
        recordFields: { placeholder: '如：整理 2024 相册，删了 150 张，建了 3 个相册' },
      };
    }
    return {
      cardConclusion: `今天花 ${min} 分钟先整理最显眼的那一块，见好就收`,
      cardReason: '从小区域开始最容易行动，完成感会带动继续做下去',
      dailyTips: [
        { title: '先清理最显眼区域', durationOrAmount: Math.max(3, Math.round(min * 0.35)) + ' 分钟', keyPoint: '选桌面/床/沙发一角，先把明显杂物归位' },
        { title: '分拣归类', durationOrAmount: Math.max(3, Math.round(min * 0.35)) + ' 分钟', keyPoint: '要留的归位、要丢的进垃圾袋、要洗的放一起' },
        { title: '擦一擦 / 扫一扫', durationOrAmount: Math.max(2, Math.round(min * 0.3)) + ' 分钟', keyPoint: '湿抹布擦一遍桌面，地面碎屑扫一下' },
        { title: '固定归位', durationOrAmount: '1 分钟', keyPoint: '常用物品放回固定位置，下次不容易乱' },
      ],
      safetyTips: [
        '整理高处物品用稳固梯凳，别踩椅子边缘或桌面',
        '清洁剂不要混用（尤其 84 消毒液与洁厕灵会产生有毒气体），使用时保持通风、戴手套',
        '缴费只走官方 App/小程序，别点陌生短信或群里的链接；重要证件票据单独收好'
      ],
      details: [
        { heading: '最小步骤', items: [`第 1 步（${Math.max(3, Math.round(min * 0.35))} 分钟）：清空最显眼的桌面/床面杂物`, `第 2 步（${Math.max(3, Math.round(min * 0.35))} 分钟）：分拣——留/扔/洗`, `第 3 步（${Math.max(2, Math.round(min * 0.3))} 分钟）：擦拭、扫地、归位`, '到时间就停，明天继续下一小块'] },
        { heading: '省力技巧', items: ['准备一个垃圾袋和一个收纳盒，边整理边分', '先处理看得见的 20% 杂物，视觉变化最大', '每天只整理一块区域，比如书桌/衣柜/玄关'] },
      ],
      alternatives: [
        { title: '只做 5 分钟版', desc: '没时间或不想动时，只清一个桌面也行。', tips: [{ title: '桌面 5 分钟', durationOrAmount: '5 分钟', keyPoint: '只把桌上的东西归位，其他不管' }] },
        { title: '先洗衣服/点开缴费', desc: '把要洗的衣服丢进洗衣机，或先把账单缴了——利用等待时间做别的。', tips: [{ title: '启动洗衣机', durationOrAmount: '2 分钟', keyPoint: '分类丢进洗衣机就不用管了' }, { title: '缴清待办账单', durationOrAmount: '5 分钟', keyPoint: '只走官方渠道缴费' }] },
      ],
      tasks: [
        { title: '清理最显眼的一块区域', desc: '选桌面/床/沙发一角，先把明显杂物归位', amountOrDuration: Math.max(3, Math.round(min * 0.35)) + ' 分钟', tips: '眼不见的地方先不管', alternatives: ['只收拾桌面'] },
        { title: '分拣归类', desc: '要留的归位、要丢的进垃圾袋、要洗的放一起', amountOrDuration: Math.max(3, Math.round(min * 0.35)) + ' 分钟', tips: '准备垃圾袋和收纳盒', alternatives: ['先把垃圾桶清空再开始'] },
        { title: '擦拭/扫地并归位', desc: '湿抹布擦一遍桌面，地面扫一下，物品放回固定位置', amountOrDuration: Math.max(2, Math.round(min * 0.3)) + ' 分钟', tips: '到点就停，见好就收', alternatives: ['只擦桌面，明天再扫地'] },
      ],
      metrics: { items: [{ label: '今日目标', value: `整理 ${min} 分钟` }, { label: '区域', value: /房间/.test(text) ? '房间' : '桌面/局部' }, { label: '原则', value: '到点就停' }], dailyTarget: 3, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：整理${/房间/.test(text) ? '房间' : '桌面'} ${min} 分钟，扔掉 1 袋杂物` },
    };
  }

  function customPlanSleep(ctx) {
    const { text, params } = ctx;
    const isMeditate = /冥想|呼吸|放松|减压/.test(text) && !/睡/.test(text);
    if (isMeditate) {
      return {
        cardConclusion: '今天花 10 分钟安静下来：闭眼专注呼吸，走神了就轻轻拉回来',
        cardReason: '每天几分钟的呼吸练习能帮助降低紧张和焦虑感',
        dailyTips: [
          { title: '找安静的地方坐下', durationOrAmount: '1 分钟', keyPoint: '椅子或床上都行，背挺直，肩膀放松' },
          { title: '专注呼吸', durationOrAmount: '5~10 分钟', keyPoint: '感受空气进出鼻腔，走神很正常，发现后拉回来就好' },
          { title: '试试 4-7-8 呼吸', durationOrAmount: '吸 4 秒、屏 7 秒、呼 8 秒 · 4 轮', keyPoint: '呼气更长，有助于身体放松' },
          { title: '结束后慢一点起身', durationOrAmount: '1 分钟', keyPoint: '活动一下手脚，喝口温水' },
        ],
        safetyTips: [
          '若感到头晕、胸闷或不适，立刻恢复自然呼吸并停下',
          '有严重焦虑、抑郁或呼吸系统疾病，请寻求专业医生/心理帮助，冥想只是辅助'
        ],
        details: [
          { heading: '冥想步骤', items: ['坐下闭眼，先做 3 次深呼吸', '把注意力放在呼吸上，走神时温柔地拉回', '结束时感谢自己留了这几分钟'] },
          { heading: '小技巧', items: ['固定时间更容易坚持（早起后或睡前）', '短而每天做，胜过一周一次一小时', '可以搭配白噪音或引导音频'] },
        ],
        alternatives: [
          { title: '散步冥想', desc: '不喜欢坐着，可以边走边感受脚步和呼吸。', tips: [{ title: '慢走 10 分钟', durationOrAmount: '10 分钟', keyPoint: '感受脚底与地面接触，不看手机' }] },
          { title: '身体扫描', desc: '躺下从头顶到脚趾依次放松每个部位。', tips: [{ title: '从头到脚扫描', durationOrAmount: '8 分钟', keyPoint: '到紧张的部位就多停留两个呼吸' }] },
        ],
        recordFields: { placeholder: '如：做了 10 分钟呼吸冥想，做了 4 轮 4-7-8 呼吸' },
      };
    }
    return {
      cardConclusion: '今晚睡前 30 分钟放下手机，按固定流程放松，到点就上床',
      cardReason: '固定上床时间 + 减少屏幕刺激，是最有效的助眠方法',
      dailyTips: [
        { title: '固定上床时间', durationOrAmount: params.period === '晚上' ? '今晚按计划时间上床' : '23:00 前上床', keyPoint: '每天差不多时间睡，周末别差太多' },
        { title: '睡前 30 分钟放松', durationOrAmount: '30 分钟', keyPoint: '放下手机 → 洗漱 → 拉伸/看书/深呼吸' },
        { title: '限制咖啡因', durationOrAmount: '下午 2 点后不喝', keyPoint: '咖啡、浓茶、奶茶、能量饮料都算' },
        { title: '卧室环境', durationOrAmount: '整晚', keyPoint: '灯光调暗、保持安静和微凉，手机放远充电' },
      ],
      safetyTips: [
        '躺下 20 分钟仍睡不着就起身做点无聊的事，有困意再回床，别越躺越焦虑',
        '不要靠酒精助眠；长期失眠、打鼾憋醒或白天严重嗜睡，请去睡眠科/呼吸科就医',
        '褪黑素等助眠产品请遵医嘱或按说明书，不要长期自行服用'
      ],
      details: [
        { heading: '睡前 30 分钟流程', items: ['提前定好闹钟后不再看手机', '洗漱、换睡衣，把灯光调暗', '做 5 分钟拉伸或 4-7-8 呼吸（吸 4 秒、屏 7 秒、呼 8 秒）', '有困意就上床'] },
        { heading: '白天配合', items: ['早上固定时间起床，拉开窗帘见光', '午睡不超过 30 分钟，下午 3 点后不睡', '下午 2 点后不摄入咖啡因'] },
      ],
      alternatives: [
        { title: '4-7-8 呼吸助眠', desc: '躺在床上就能做，帮助身体从紧张切换到放松。', tips: [{ title: '4-7-8 呼吸', durationOrAmount: '4~6 轮', keyPoint: '鼻吸 4 秒、屏息 7 秒、口呼 8 秒' }] },
        { title: '热水澡 + 泡脚', desc: '睡前 1 小时洗个温水澡或泡脚 10 分钟，体温下降后更容易入睡。', tips: [{ title: '温水泡脚', durationOrAmount: '10~15 分钟', keyPoint: '水温 40℃ 左右，泡完擦干保暖' }] },
      ],
      recordFields: { placeholder: '如：23:10 上床，睡前做了 10 分钟呼吸放松，没看手机' },
    };
  }

  /* ==========================================================================
     场景规划型自定义模块：槽位模板注册表（先补充关键信息 → 生成分栏方案）
     ========================================================================== */
  const TRAVEL_DB = [
    { city: '北京', aliases: ['帝都', '京城'], best: '4~5月、9~10月',
      attractions: ['故宫：提前预约，午门进神武门出', '天安门广场：看升旗要早起并带证件', '颐和园：昆明湖和长廊，慢逛半天', '八达岭/慕田峪长城：早出发避开人流', '南锣鼓巷/什刹海：胡同夜景与小店'],
      foods: ['北京烤鸭：卷饼配甜面酱和葱丝', '老北京炸酱面：去本地面馆', '铜锅涮羊肉：清汤配麻酱', '驴打滚/豌豆黄：小吃甜点'],
      avoid: ['故宫、国博等热门场馆提前网上预约，很多周一闭馆', '景区周边“低价一日游”谨慎选择', '爬长城穿舒适运动鞋'],
      stay: ['前门/王府井：看升旗、逛故宫方便，地铁便利', '什刹海/南锣鼓巷：胡同氛围，适合慢逛', '国贸/三里屯：商圈热闹，吃喝选择多'],
      tips: ['地铁覆盖广，手机扫码乘车最方便', '出发前查好各景点开放时间与预约要求', '春秋温差大，带件薄外套'] },
    { city: '上海', aliases: ['魔都', '申城'], best: '3~5月、9~11月',
      attractions: ['外滩：万国建筑群，晚上灯光最好看', '豫园/城隍庙：老城厢和江南园林', '迪士尼乐园：适合玩一整天', '武康路/安福路：梧桐树下 Citywalk', '上海博物馆：免费，提前预约'],
      foods: ['小笼包/生煎：趁热吃，先开窗后喝汤', '本帮红烧肉：浓油赤酱', '葱油拌面：简单但很香', '鲜肉月饼：现烤的最好吃'],
      avoid: ['外滩/南京路节假日人非常多，错峰去', '景区附近网红店排队久，可找点评高分的老字号', '打车高峰难等，首选地铁'],
      stay: ['人民广场/南京东路：地铁枢纽，去哪都方便', '外滩/陆家嘴：看夜景，预算稍高', '静安寺/武康路：氛围好，适合 Citywalk'],
      tips: ['办一张交通卡或手机乘车码', '热门餐厅提前取号', '博物馆多需提前预约'] },
    { city: '成都', aliases: ['蓉城', '天府'], best: '3~6月、9~11月',
      attractions: ['大熊猫繁育研究基地：早上去熊猫最活跃', '宽窄巷子：老成都街巷，适合清晨人少时逛', '武侯祠 & 锦里：三国文化与夜景小吃', '太古里 & 春熙路：潮流商圈', '人民公园：喝盖碗茶、体验慢生活'],
      foods: ['火锅：牛油锅底配香油蒜泥，微辣就够', '串串香：按签计价，冷锅更清爽', '夫妻肺片：红油麻辣', '担担面 & 甜水面：干拌香辣', '冰粉：解辣必备'],
      avoid: ['景区门口的网红小吃谨慎排队，找居民区老店', '火锅别一次点太多荤菜，先点经典再按需加', '热门时段别硬打车，地铁更方便'],
      stay: ['春熙路/太古里：地铁便利、吃喝逛集中，首次来首选', '宽窄巷子/人民公园：老城区氛围好', '火车南站/世纪城：去熊猫基地或周边交通方便'],
      tips: ['熊猫基地建议早上 8 点前到', '热门火锅店提前线上取号', '天气多变随身带伞'] },
    { city: '杭州', aliases: ['杭城', '临安'], best: '3~5月、9~11月',
      attractions: ['西湖：断桥、苏堤、白堤，建议骑行或步行', '灵隐寺 & 飞来峰：早去人少', '西溪湿地：坐船看芦苇', '河坊街/南宋御街：老街小吃', '龙井村：茶园和慢生活'],
      foods: ['西湖醋鱼：口味清淡的人再试', '东坡肉：肥而不腻', '龙井虾仁：清爽鲜嫩', '片儿川：杭州特色面', '葱包桧：街边小吃'],
      avoid: ['西湖边节假日人挤人，早起或傍晚去', '龙井村买茶先问清价格再买', '景区附近餐厅先看菜单价格'],
      stay: ['湖滨/断桥：出门就是西湖，逛街方便', '武林广场：地铁枢纽，性价比高', '西溪/龙井：安静环境好，适合度假'],
      tips: ['环湖骑行或坐游船更轻松', '灵隐寺需另购香花券', '雨天西湖也别有一番味道，带把伞'] },
    { city: '西安', aliases: ['长安', '古城'], best: '3~5月、9~10月',
      attractions: ['兵马俑：提前预约，最好跟讲解', '西安城墙：骑行一圈或傍晚走一段', '大雁塔 & 大唐不夜城：夜景热闹', '陕西历史博物馆：提前预约', '回民街：小吃集中，避开高峰'],
      foods: ['肉夹馍：腊汁肉夹馍最经典', '羊肉泡馍：自己掰馍更入味', 'biangbiang 面：宽面油泼香辣', '凉皮：酸辣爽口', '甑糕：甜糯米小吃'],
      avoid: ['回民街主街价格偏高，可往小巷子里走', '兵马俑、陕历博务必提前预约', '景区讲解员选官方讲解'],
      stay: ['钟楼/鼓楼：市中心，去回民街和城墙方便', '大雁塔/曲江：夜景好，酒店选择多', '北客站附近：高铁出行方便'],
      tips: ['城墙骑行注意防晒补水', '景点之间地铁+打车结合', '气候干燥多喝水'] },
    { city: '重庆', aliases: ['山城', '雾都'], best: '3~5月、9~11月',
      attractions: ['洪崖洞：晚上亮灯像童话，外面拍照即可', '解放碑/八一好吃街：市中心和美食', '磁器口古镇：老街小吃', '李子坝轻轨穿楼：打卡拍照', '南山一棵树：看山城夜景'],
      foods: ['重庆火锅：微辣也很辣，配唯怡豆奶或冰粉', '小面：早餐来一碗', '酸辣粉：红薯粉爽滑', '毛血旺：麻辣过瘾', '烤脑花/烤鱼：夜宵首选'],
      avoid: ['洪崖洞里面人多电梯难等，从外面看更美', '爬坡上坎多，别穿高跟鞋或硬底鞋', '火锅点微辣先试，别高估吃辣能力'],
      stay: ['解放碑/洪崖洞：景点集中，步行可达', '观音桥：商圈热闹，性价比高', '南滨路：看江景夜景'],
      tips: ['导航注意“立体城市”，多留步行时间', '带好消食片和肠胃药', '夜景最佳时间是晚上 7~9 点'] },
    { city: '广州', aliases: ['羊城', '花城'], best: '10~12月、3~4月',
      attractions: ['广州塔（小蛮腰）：夜景地标', '沙面岛：欧陆风情街区', '陈家祠：岭南建筑精华', '北京路/上下九：老城商业街', '白云山：登高看城市'],
      foods: ['早茶：虾饺、烧卖、肠粉、凤爪', '白切鸡：蘸姜葱酱', '煲仔饭：锅巴香脆', '云吞面/牛杂：街头小吃', '双皮奶/糖水：甜品'],
      avoid: ['早茶热门茶楼周末排队久，早点去', '夏天炎热多雨，带伞和防晒', '景区周边拉客的餐厅谨慎选择'],
      stay: ['北京路/公园前：地铁方便，老城风情', '珠江新城/广州塔：夜景好、酒店新', '上下九/荔湾：吃早茶逛老街方便'],
      tips: ['早茶可以安排一整个上午慢慢吃', '地铁扫码出行很方便', '随时带伞防晒防雨'] },
    { city: '深圳', aliases: ['鹏城'], best: '10~次年4月',
      attractions: ['深圳湾公园：海边骑行看日落', '世界之窗/欢乐谷：主题乐园', '华侨城创意园：文艺小店', '大梅沙/小梅沙：海滨沙滩', '莲花山公园：俯瞰城市中轴'],
      foods: ['潮汕牛肉火锅：现切鲜牛肉', '肠粉：早餐来一份', '烧腊双拼：叉烧烧鹅', '椰子鸡：清甜不辣', '糖水：双皮奶、杨枝甘露'],
      avoid: ['夏季暴晒，中午少安排户外', '海边注意防晒和安全，别去危险礁石', '主题乐园提前网上买票'],
      stay: ['福田/会展中心：地铁枢纽', '南山/科技园：靠近景点和商圈', '大梅沙附近：海边度假，预算稍高'],
      tips: ['公园和海边多，带好防晒和驱蚊', '地铁覆盖广，扫码乘车', '周末提前预定热门餐厅'] },
    { city: '南京', aliases: ['金陵'], best: '3~5月、9~11月',
      attractions: ['中山陵/明孝陵：钟山风景区，建议半天', '夫子庙/秦淮河：夜景和庙会小吃', '总统府：近代历史建筑', '南京博物院：免费，提前预约', '老门东：老街美食'],
      foods: ['盐水鸭：咸香鲜嫩', '鸭血粉丝汤：暖胃', '小笼包/汤包：先开窗后喝汤', '牛肉锅贴：外酥里嫩', '梅花糕：甜糯小吃'],
      avoid: ['中山陵、南博等提前预约', '夫子庙主街餐厅价格偏高，可去老门东', '春秋梧桐絮多，过敏人群带口罩'],
      stay: ['新街口：市中心地铁枢纽', '夫子庙/老门东：夜景和老街方便', '钟山/苜蓿园：环境好，去中山陵近'],
      tips: ['钟山景区大，穿舒适鞋子', '景点多需预约', '春天赏樱秋天梧桐，注意天气'] },
    { city: '苏州', aliases: ['姑苏', '平江'], best: '3~5月、9~11月',
      attractions: ['拙政园：苏州园林代表，早点去', '平江路/山塘街：水巷古街，晚上灯笼很美', '虎丘：斜塔和剑池', '苏州博物馆：贝聿铭设计，免费但要预约', '同里/周庄古镇：水乡一日游'],
      foods: ['苏式汤面：焖肉面、蟹粉面', '松鼠桂鱼：酸甜酥脆', '生煎/蟹壳黄：小吃', '苏式糕点：桂花糕、枣泥麻饼', '糖粥：街头甜品'],
      avoid: ['园林周末人多，早上开门就去', '苏博、拙政园旺季要提前预约', '古街景区周边吃饭先看价'],
      stay: ['观前街/平江路：老城中心，逛园林方便', '山塘街：夜景好、客栈多', '金鸡湖：商圈现代，酒店新'],
      tips: ['古镇游提前查好班车/自驾停车', '梅雨季带伞', '园林配讲解更有意思'] },
    { city: '厦门', aliases: ['鹭岛'], best: '3~5月、10~11月',
      attractions: ['鼓浪屿：提前订船票，上岛步行', '曾厝垵/环岛路：小吃和海边骑行', '南普陀寺 & 厦门大学：校园与古寺', '沙坡尾：文艺渔港街区', '植物园：雨林和多肉区'],
      foods: ['沙茶面：闽南特色', '海蛎煎：外酥里嫩', '姜母鸭：香气足', '土笋冻：特色小吃按需尝试', '花生汤：甜汤'],
      avoid: ['鼓浪屿船票提前在官方渠道订', '海边海鲜先问价、看称重', '台风季关注天气通知'],
      stay: ['中山路/轮渡：去鼓浪屿和逛街方便', '曾厝垵：靠近海边，民宿多', '湖里/火车站：交通便利性价比高'],
      tips: ['防晒必备', '环岛路骑行很舒服', '鼓浪屿要留出半天到一天'] },
    { city: '青岛', aliases: ['岛城'], best: '5~10月',
      attractions: ['栈桥 & 小鱼山：老城区海景', '八大关：万国建筑与林荫路', '五四广场/奥帆中心：夜景和海风', '崂山：海边山景，适合一日游', '啤酒博物馆：了解青岛啤酒'],
      foods: ['青岛啤酒配海鲜：去本地人常去的店', '辣炒蛤蜊：下酒菜', '鲅鱼水饺：鲜', '排骨米饭：实在', '海菜凉粉：地方小吃'],
      avoid: ['海鲜先问价再点，避免“天价海鲜”', '夏天海边人多，防晒防晒', '啤酒节期间住宿提前订'],
      stay: ['栈桥/中山路：老城区，海边步行可达', '五四广场：商圈现代', '石老人/崂山：海边度假'],
      tips: ['海风大，带件外套', '地铁+打车出行方便', '夏季是最佳季节但人多'] },
    { city: '长沙', aliases: ['星城'], best: '3~5月、9~11月',
      attractions: ['橘子洲：青年毛泽东雕像和江景', '岳麓山 & 湖南大学：爬山逛校园', '太平街：老街小吃', '湖南省博物馆：马王堆汉墓，提前预约', '超级文和友：复古街景打卡'],
      foods: ['臭豆腐：外焦里嫩', '糖油粑粑：甜糯', '口味虾/小龙虾：宵夜必备', '剁椒鱼头：香辣下饭', '茶颜悦色：本地奶茶'],
      avoid: ['口味虾等热门店深夜排队久，提前取号', '辣度普遍较高，不嗜辣先点微辣', '景点排队久，尽量工作日去'],
      stay: ['五一广场：市中心，吃喝玩乐集中', '岳麓山/大学城：氛围年轻', '高铁南站：出行方便'],
      tips: ['夜生活丰富，注意安全', '多备肠胃药', '博物馆提前预约'] },
    { city: '武汉', aliases: ['江城'], best: '3~4月、9~11月',
      attractions: ['黄鹤楼：地标，登楼看长江', '东湖：骑行或坐船', '武汉大学：樱花季需预约', '户部巷/粮道街：小吃街', '江汉路：老建筑步行街'],
      foods: ['热干面：过早必吃', '三鲜豆皮：早餐', '武昌鱼：清蒸最鲜', '鸭脖：当零食', '面窝/糊汤粉：本地小吃'],
      avoid: ['樱花季武大需预约且人非常多', '夏天非常闷热，避开正午', '户部巷小吃价格略高，可去粮道街'],
      stay: ['江汉路/汉口：商圈地铁方便', '武昌/黄鹤楼：景区近', '东湖/光谷：环境好'],
      tips: ['地铁过江方便', '带防晒和雨伞', '早餐“过早”文化值得体验'] },
    { city: '三亚', aliases: ['鹿城'], best: '10~次年4月',
      attractions: ['亚龙湾：沙滩海水最漂亮', '蜈支洲岛：浮潜和水上项目', '天涯海角：经典地标', '南山文化旅游区：海上观音', '第一市场：买海鲜加工'],
      foods: ['清补凉：椰奶甜品', '海南鸡饭：鸡肉鲜嫩', '海鲜加工：第一市场买了到店里加工', '椰子饭/文昌鸡：本地特色', '抱罗粉/后安粉：早餐'],
      avoid: ['海鲜加工先问清加工费', '出租车不打表或拉客的不坐，用打车软件', '海边注意防晒和离岸流'],
      stay: ['亚龙湾：酒店沙滩好，适合度假', '三亚湾：离市区近、性价比高', '大东海：热闹方便'],
      tips: ['冬季旺季酒店提前订', '防晒霜、太阳镜必不可少', '租车/打车提前确认价格'] },
    { city: '哈尔滨', aliases: ['冰城'], best: '12~2月（冰雪季）、6~8月避暑',
      attractions: ['中央大街：欧式建筑和冰棍', '冰雪大世界：冬季必去，穿厚点', '索菲亚教堂：拍照打卡', '松花江：冬天冰上活动', '太阳岛：雪博会'],
      foods: ['锅包肉：酸甜酥脆', '红肠：本地特产', '马迭尔冰棍：中央大街边走边吃', '铁锅炖：冬天暖身', '杀猪菜：东北味'],
      avoid: ['冬天零下二三十度，必须穿羽绒服、帽子手套和防滑鞋', '手机在低温下掉电快，带充电宝贴身放', '冰雪季热门门票提前网上买'],
      stay: ['中央大街附近：步行逛核心景点', '哈西站：高铁方便', '松北：离冰雪大世界近'],
      tips: ['冬季防冻伤，暖宝宝很有用', '室内外温差大，注意穿脱', '旺季提前订酒店'] },
    { city: '昆明', aliases: ['春城'], best: '全年皆宜，3~5月看花',
      attractions: ['滇池 & 海埂大坝：冬天看红嘴鸥', '石林：喀斯特地貌一日游', '云南大学 & 翠湖：校园和公园', '斗南花市：亚洲最大鲜切花市场', '西山龙门：俯瞰滇池'],
      foods: ['过桥米线：汤鲜', '汽锅鸡：原汁原味', '鲜花饼：伴手礼', '小锅米线：本地早餐', '野生菌火锅（雨季按季选正规店）'],
      avoid: ['吃野生菌要选正规店、煮熟再吃', '紫外线强，防晒','昼夜温差大带外套'],
      stay: ['翠湖/南屏街：市中心，逛吃方便', '滇池边：风景好适合度假', '南亚/呈贡：性价比高'],
      tips: ['石林较远安排一整天', '注意防晒和补水', '鲜花便宜，可去斗南花市'] },
    { city: '大理', aliases: ['苍山洱海'], best: '3~5月、9~11月',
      attractions: ['洱海：骑行或包车环湖', '大理古城：人民路和洋人街', '苍山：索道上山看云海', '喜洲古镇：白族建筑和稻田', '双廊：海景小镇'],
      foods: ['白族三道茶：体验当地茶礼', '酸辣鱼：洱海鱼', '乳扇：烤着吃', '喜洲破酥粑粑：甜咸都好吃', '凉鸡米线'],
      avoid: ['环洱海租车/电动车要确认车况和电量', '古城酒吧消费先看价', '紫外线强，防晒必备'],
      stay: ['大理古城：热闹方便', '才村/龙龛码头：看日出方便', '双廊/喜洲：海景民宿'],
      tips: ['环湖一天别太赶，选几段慢玩', '早晚温差大带外套', '旺季提前订海景房'] },
    { city: '丽江', aliases: ['古城'], best: '3~5月、9~11月',
      attractions: ['丽江古城：四方街和大水车', '玉龙雪山：提前订索道票', '束河古镇：比大研安静', '拉市海：骑马划船（选正规商家）', '泸沽湖：需 2 天'],
      foods: ['腊排骨火锅：本地特色', '纳西烤鱼', '鸡豆凉粉', '纳西粑粑', '云南鲜花饼'],
      avoid: ['古城内购物先问价、理性消费', '玉龙雪山索道票旺季提前抢，注意高原反应', '拉市海选正规旅行社'],
      stay: ['大研古城客栈：体验古城氛围', '束河古镇：安静', '古城周边：性价比高'],
      tips: ['海拔较高避免剧烈运动、多喝水', '早晚温差大', '防晒必备'] },
    { city: '桂林', aliases: ['山水甲天下'], best: '4~10月',
      attractions: ['漓江竹筏/游船：山水精华', '象鼻山：桂林城徽', '阳朔西街：夜晚热闹', '遇龙河：竹筏更安静', '龙脊梯田：需单独一天'],
      foods: ['桂林米粉：早餐卤菜粉', '啤酒鱼：阳朔特色', '田螺酿：地方菜', '荔浦芋头扣肉', '桂花糕'],
      avoid: ['竹筏/游船选正规码头售票处', '石林景区外拉客的谨慎', '雨季水位变化提前确认是否开放'],
      stay: ['桂林市区两江四湖附近：逛市区方便', '阳朔西街：夜生活丰富', '遇龙河/十里画廊：田园民宿'],
      tips: ['桂林—阳朔可坐动车或大巴', '带防晒和驱蚊', '龙脊梯田看日出需住一晚'] },
  ];

  function findTravelCity(input) {
    const t = String(input || '').trim().toLowerCase();
    if (!t) return null;
    for (const c of TRAVEL_DB) {
      const keys = [c.city, ...(c.aliases || [])].map(k => k.toLowerCase());
      if (keys.some(k => t.includes(k) || (t.length >= 2 && k.includes(t)))) return c;
    }
    return null;
  }

  const SCENE_PLAN_REGISTRY = [
    { key: '旅游出行', label: '旅游', icon: 'sun', color: '#5C93B8',
      keys: ['旅游', '旅行', '出游', '自由行', '跟团游', '周边游', '度假', '自驾游', '攻略', '玩几天'],
      slots: [
        { key: 'destination', label: '目的地（必填）', placeholder: '如：成都、北京、杭州、三亚…', required: true },
        { key: 'days', label: '天数', type: 'number', default: '3', placeholder: '默认 3 天' },
        { key: 'budget', label: '预算档位', type: 'select', options: ['经济', '舒适', '品质'], default: '舒适' },
        { key: 'style', label: '同行 / 偏好（可选）', placeholder: '如：情侣·美食 / 亲子·自然 / 独自·人文' },
      ] },
    { key: '出差', label: '出差', icon: 'note', color: '#60798C',
      keys: ['出差', '商务出行', '差旅', '公出'],
      slots: [
        { key: 'destination', label: '出差城市（必填）', placeholder: '如：上海、深圳、北京…', required: true },
        { key: 'days', label: '天数', type: 'number', default: '2', placeholder: '默认 2 天' },
        { key: 'budget', label: '预算档位', type: 'select', options: ['经济', '舒适', '品质'], default: '舒适' },
        { key: 'purpose', label: '目的（可选）', placeholder: '如：客户拜访 / 开会 / 培训' },
      ] },
    { key: '装修', label: '装修', icon: 'star', color: '#C08A52',
      keys: ['装修', '家装', '软装', '翻新', '装修房子', '改造房间'],
      slots: [
        { key: 'room', label: '空间（必填）', type: 'select', options: ['全屋', '客厅', '卧室', '厨房', '卫生间', '阳台'], default: '客厅', required: true },
        { key: 'budget', label: '预算档位', type: 'select', options: ['经济（3~5万）', '舒适（6~10万）', '品质（12万+）'], default: '舒适（6~10万）' },
        { key: 'style', label: '风格', type: 'select', options: ['简约', '北欧', '奶油风', '原木', '新中式', '工业风'], default: '简约' },
        { key: 'note', label: '补充说明（可选）', placeholder: '如：老房翻新 / 带娃 / 预算 5 万' },
      ] },
    { key: '求职面试', label: '求职 / 面试', icon: 'note', color: '#4C8C7A',
      keys: ['求职', '面试', '找工作', '简历', '校招', '社招', '跳槽', '秋招', '春招'],
      slots: [
        { key: 'position', label: '目标岗位（必填）', placeholder: '如：前端开发 / 产品经理 / 教师…', required: true },
        { key: 'industry', label: '行业 / 公司类型（可选）', placeholder: '如：互联网 / 国企 / 外企' },
        { key: 'stage', label: '目前阶段', type: 'select', options: ['投简历', '笔试', '面试准备', 'HR面 / 谈薪'], default: '面试准备' },
      ] },
    { key: '备考计划', label: '备考', icon: 'school', color: '#60798C',
      keys: ['备考', '考研', '考公', '四六级', '教资', '雅思', '托福', '期末复习', '冲刺计划', '考试计划'],
      slots: [
        { key: 'subject', label: '科目 / 考试（必填）', placeholder: '如：考研英语 / 四级 / 教资 / 高数…', required: true },
        { key: 'examTime', label: '考试时间 / 剩余天数', placeholder: '如：30天 / 2027-01-10', default: '30天' },
        { key: 'dailyMinutes', label: '每天可用时长（分钟）', type: 'number', default: '60', placeholder: '默认 60' },
      ] },
    { key: '聚会', label: '聚会', icon: 'game', color: '#8A6BA8',
      keys: ['聚会', '聚餐', '派对', '团建', '生日会', '轰趴', '请客'],
      slots: [
        { key: 'people', label: '人数', type: 'number', default: '6', placeholder: '默认 6 人' },
        { key: 'budget', label: '人均预算', type: 'select', options: ['经济（100 元内）', '舒适（100~200 元）', '品质（200 元+）'], default: '舒适（100~200 元）' },
        { key: 'occasion', label: '场合', type: 'select', options: ['朋友聚餐', '生日派对', '家庭聚会', '同事团建'], default: '朋友聚餐' },
        { key: 'note', label: '补充偏好（可选）', placeholder: '如：不吃辣 / 有老人小孩 / 想在家里办' },
      ] },
    { key: '搬家', label: '搬家', icon: 'check', color: '#60798C',
      keys: ['搬家', '乔迁', '搬宿舍'],
      slots: [
        { key: 'when', label: '搬家时间', placeholder: '如：本周六 / 月底', default: '本周' },
        { key: 'home', label: '新房情况', type: 'select', options: ['合租单间', '一居室', '两居室', '三居室及以上'], default: '一居室' },
        { key: 'budget', label: '预算', type: 'select', options: ['经济（自己搬）', '舒适（货拉拉/搬家师傅）', '品质（全程打包服务）'], default: '舒适（货拉拉/搬家师傅）' },
      ] },
    { key: '理财', label: '理财', icon: 'check', color: '#4C8C7A',
      keys: ['理财', '投资', '存钱计划', '攒钱', '基金定投'],
      slots: [
        { key: 'goal', label: '目标', type: 'select', options: ['攒应急金', '还清债务', '开始投资', '攒一笔大额'], default: '攒应急金' },
        { key: 'monthly', label: '每月可存（元）', type: 'number', default: '1000', placeholder: '如：1000' },
        { key: 'risk', label: '风险偏好', type: 'select', options: ['保守', '稳健', '进取'], default: '稳健' },
      ] },
    { key: '通用规划', label: '通用规划', icon: 'star', color: '#0E7490', keys: [], generic: true,
      slots: [
        { key: 'goal', label: '你想让这个模块帮你解决什么？（可调整）', placeholder: '如：学会剪辑 / 提高效率 / 规划一次活动…' },
        { key: 'info', label: '需要哪些关键信息 / 限制（可选）', placeholder: '如：每天30分钟 / 预算500元 / 零基础' },
        { key: 'time', label: '期望时间 / 周期（可选）', placeholder: '如：2周内 / 本周' },
      ] },
  ];

  function detectSceneTemplate(text) {
    const t = String(text || '').toLowerCase();
    const all = [];
    SCENE_PLAN_REGISTRY.forEach(def => (def.keys || []).forEach(k => all.push({ k: k.toLowerCase(), def })));
    all.sort((a, b) => b.k.length - a.k.length);
    for (const item of all) if (t.includes(item.k)) return item.def;
    return null;
  }

  function buildSceneTravel(values, ctx) {
    const destRaw = String(values.destination || '').trim();
    const days = Math.max(1, Math.min(30, parseInt(values.days, 10) || 3));
    const budget = ['经济', '舒适', '品质'].includes(values.budget) ? values.budget : '舒适';
    const pref = String(values.style || '').trim();
    const info = findTravelCity(destRaw);
    const city = info ? info.city : destRaw;
    const pl = [];
    if (/美食/.test(pref)) pl.push('美食');
    if (/自然|户外|风景/.test(pref)) pl.push('自然');
    if (/人文|历史|文化|博物馆/.test(pref)) pl.push('人文');
    if (/亲子|孩子|小孩|带娃/.test(pref)) pl.push('亲子');
    if (/情侣|恋人|对象/.test(pref)) pl.push('情侣');
    if (/独自|一个人|solo/i.test(pref)) pl.push('独自');
    const prefLabel = pl.length ? '·' + pl.join('·') : '';
    const title = `${city}${days}天${budget}${prefLabel}游`;
    const budgetPerDay = budget === '经济' ? '300~500 元/天' : budget === '品质' ? '1500 元+/天' : '600~1000 元/天';
    const stayTier = budget === '经济' ? '青旅或快捷连锁，优先地铁口' : budget === '品质' ? '精品酒店或高端连锁，重位置和服务' : '中档连锁或高评分民宿';
    const prefSafety = [];
    if (pl.includes('亲子')) prefSafety.push('带娃出行：注意看管孩子、避免人多走散，备好零食和常用药');
    if (pl.includes('独自')) prefSafety.push('独自出行：把行程告诉家人朋友，夜间走大路，住宿选正规平台');
    if (pl.includes('情侣')) prefSafety.push('两人出行：人多的地方看好随身物品');
    if (!info) {
      const gen = [
        `第 1 天｜上午 老城区/地标景点 → 下午 博物馆或公园 → 晚上 美食街或夜市（交通：地铁+步行）`,
        `第 2 天｜上午 人气最高的景点 → 下午 当地特色街区 → 晚上 找本地人常去的老店吃特色菜`,
        `第 3 天｜上午 自由活动/买伴手礼 → 下午 预留返程时间`,
        '备选：天气不好就把户外景点换成博物馆/商场/书店；每天只定 1 个主目标，别排太满',
      ];
      return {
        cardConclusion: title + '（通用攻略框架）',
        cardReason: `本地数据库暂未收录「${destRaw}」的详细数据，先给你通用攻略框架；出发前可再核对最新信息或用小智 AI 增强`,
        dailyTips: [
          { title: '出发前先查 3 件事', durationOrAmount: '10 分钟', keyPoint: `搜索「${city}必去景点」「${city}必吃美食」「${city}住哪方便」，收藏前 3 个` },
          { title: '行程别排太满', durationOrAmount: `每天 1 个主景点 + 1 个备选`, keyPoint: '留出午休和通勤时间，玩得更轻松' },
          { title: '住宿选交通方便处', durationOrAmount: stayTier, keyPoint: '优先地铁沿线或市中心，减少换乘' },
          { title: '预算参考', durationOrAmount: `约 ${budgetPerDay}`, keyPoint: '提前订票订房通常更便宜' },
        ],
        safetyTips: ['出发前在官方渠道确认景点开放、预约和天气情况', '注意保管证件与财物，夜间走大路，选择正规餐厅和住宿', ...prefSafety],
        details: [
          { heading: '🍜 美食怎么找', items: ['打开本地生活 App 看「本地人推荐」和高分老店', '避开景区门口拉客的店，巷子里的老店更地道', '每到一个地方先问当地人招牌菜'] },
          { heading: '🏨 住宿建议', items: ['优先选市中心或地铁沿线', stayTier, '看近期真实评价和交通距离'] },
          { heading: '🗺 行程建议', items: gen },
          { heading: '🎒 行前清单', items: ['证件：身份证、优惠证件（如有）', '查天气带伞和合适外套', '提前预约热门景点，下载地图/乘车码', '备好充电宝和常用药'] },
        ],
        alternatives: [
          { title: '慢节奏版', desc: '每天只安排 1 个主景点 + 1 条美食街，多留休息时间。', tips: [{ title: '慢游', durationOrAmount: '每天 1 个主景点', keyPoint: '少走多看，体验更好' }] },
          { title: '雨天 / 室内备选', desc: '把户外换成博物馆、美术馆、书店或商场。', tips: [{ title: '室内备选', durationOrAmount: '半天', keyPoint: '按行程临时替换' }] },
        ],
        recordFields: { placeholder: `如：${city}${days}天，打卡了___、吃了___，花费 xxx 元` },
      };
    }
    const A = info.attractions, F = info.foods;
    const nm = (s) => String(s).split('：')[0];
    const itin = [];
    itin.push(`第 1 天｜上午 ${nm(A[0])} → 下午 ${nm(A[1])} → 晚上 逛美食街吃${nm(F[0])}（交通：地铁/打车到景区，步行游览）`);
    if (days >= 2) itin.push(`第 2 天｜上午 ${nm(A[2])} → 下午 ${nm(A[3] || A[0])} → 晚上 看夜景或散步，晚餐试${nm(F[1] || F[0])}`);
    if (days >= 3) itin.push(`第 3 天｜上午 ${nm(A[4] || A[2])} → 下午 自由活动/买伴手礼 → 晚上 吃顿${nm(F[2] || F[0])}收尾`);
    if (days > 3) itin.push(`第 4 天起：可安排周边一日游或把喜欢的景点二刷；第 ${days} 天预留 2 小时到车站/机场`);
    if (pl.includes('美食')) itin.push('偏好美食：每天留一顿给本地人常去的老店或夜市，避开景区门口拉客店');
    if (pl.includes('自然')) itin.push('偏好自然：公园/山水类景点放上午，人少光线好');
    if (pl.includes('人文')) itin.push('偏好人文：博物馆/古迹提前查开放时间和预约要求');
    if (pl.includes('亲子')) itin.push('亲子出行：每天安排午休，备好零食和水，行程别太赶');
    if (pl.includes('情侣')) itin.push('情侣出行：晚上安排一段夜景散步或咖啡馆');
    itin.push('备选：遇到下雨或体力不支，把户外景点换成博物馆/商场/书店，喝杯下午茶休息');

    const checklist = [
      '证件：身份证（必带）、学生证/优惠证件（如有）',
      `天气：最佳季节 ${info.best}；出发前查当地天气，带伞和外套`,
      '预约：热门景点/博物馆提前 1~3 天在官方渠道预约，注意闭馆日',
      '交通：手机装好地图和乘车码，以地铁+步行为主，打车避开高峰',
      '安全：随身财物看好，夜间走大路，选正规餐厅和住宿',
      ...info.tips,
    ];
    const foodsSection = [...F, ...info.avoid.map(a => '避坑：' + a)];
    const staySection = [...info.stay, `按「${budget}」档：${stayTier}`];
    return {
      cardConclusion: title,
      cardReason: `${city}的${days}天${budget}行程：必去景点、必吃美食、住宿区域和行程安排都整理好了`,
      dailyTips: [
        { title: '必去景点', durationOrAmount: A.slice(0, 3).map(nm).join(' · '), keyPoint: A.slice(0, 3).join('；') },
        { title: '必吃美食', durationOrAmount: F.slice(0, 3).map(nm).join(' · '), keyPoint: F.slice(0, 3).join('；') },
        { title: '住宿区域', durationOrAmount: nm(info.stay[0]), keyPoint: info.stay.slice(0, 2).join('；') + '。' + stayTier },
        { title: '预算参考', durationOrAmount: `${days} 天约 ${budgetPerDay}`, keyPoint: '含住宿餐饮门票，提前订票订房更省' },
      ],
      safetyTips: [
        '重要证件和手机分开放，注意防偷防骗；夜间走大路，选正规餐厅和住宿',
        '户外/山区/海边注意天气与安全提示，不冒险走野路、不擅自下水',
        '行程别排太满，留出休息和弹性时间；身体不适及时就医',
        ...prefSafety,
      ],
      details: [
        { heading: '🍜 特色美食（必吃 + 避坑）', items: foodsSection },
        { heading: '🏨 周边住宿（区域 + 为什么住这）', items: staySection },
        { heading: '🗺 行程建议（按天/时段，含交通与备选）', items: itin },
        { heading: '🎒 行前清单 / 注意事项', items: checklist },
      ],
      alternatives: [
        { title: '慢节奏版', desc: '每天只安排 1 个主景点 + 1 条美食街，午休更充足。', tips: [{ title: '慢游行程', durationOrAmount: '每天 1 主景点', keyPoint: '少走多看，体验更好' }] },
        { title: '雨天 / 室内备选', desc: '把户外景点换成博物馆、美术馆、书店或商场。', tips: [{ title: '室内备选', durationOrAmount: '半天', keyPoint: '按行程临时替换' }] },
      ],
      tasks: [
        { title: '预订交通与住宿', desc: `${city} ${days} 天：先订可退改的车票/机票和住宿（${stayTier}）`, amountOrDuration: '出发前 3~7 天', tips: '优先市中心或地铁沿线，看近期真实评价' },
        { title: '预约热门景点', desc: `提前在官方渠道预约：${A.slice(0, 2).map(nm).join('、')}`, amountOrDuration: '出发前 1~3 天', tips: '注意闭馆日和预约时段' },
        { title: '整理行前物品', desc: '证件、充电宝、雨伞、常用药、合适衣物', amountOrDuration: '出发前一晚', tips: '按上方行前清单逐项核对' },
        { title: `${city}行程打卡`, desc: `第 1 天：${nm(A[0])} → ${nm(A[1])}；${days > 1 ? '之后按行程建议走' : '当天往返注意时间'}`, amountOrDuration: `${days} 天`, tips: '按天行程走，累了就休息，可用「换一套」切慢节奏' },
      ],
      metrics: {
        items: [
          { label: '行程天数', value: `${days} 天` },
          { label: '预算档位', value: `${budget}（约 ${budgetPerDay}）` },
          { label: '同行偏好', value: prefLabel ? prefLabel.slice(1).replace(/·/g, ' / ') : '综合' },
        ],
        dailyTarget: 4, unit: '项任务', track: 'tasks',
      },
      recordFields: { placeholder: `如：${city}${days}天，打卡${nm(A[0])}、吃${nm(F[0])}，花费 xxx 元` },
    };
  }

  function buildSceneBusinessTrip(values, ctx) {
    const city = String(values.destination || '').trim();
    const days = Math.max(1, Math.min(30, parseInt(values.days, 10) || 2));
    const purpose = String(values.purpose || '').trim();
    const budget = values.budget || '舒适';
    const info = findTravelCity(city);
    const stayTier = budget === '经济' ? '快捷连锁/地铁口' : budget === '品质' ? '商务型高端酒店' : '交通便利的中档商务酒店';
    return {
      cardConclusion: `${city}出差 ${days} 天：住交通方便处，把正事排在精力最好的时段`,
      cardReason: `围绕${purpose ? '「' + purpose + '」' : '公务'}安排行程，住宿靠近办事地点或交通枢纽`,
      dailyTips: [
        { title: '住宿位置', durationOrAmount: stayTier, keyPoint: '优先离办事地点或地铁近，减少通勤' },
        { title: '行程节奏', durationOrAmount: `${days} 天`, keyPoint: '到达日少排事，返程日预留 2 小时到车站/机场' },
        { title: '必备物品', durationOrAmount: '出发前一晚', keyPoint: '证件、电脑/充电器、名片资料、正装' },
        { title: '报销留痕', durationOrAmount: '每次消费后', keyPoint: '保留发票和行程单，方便报销' },
      ],
      safetyTips: ['提前购票并确认行程；证件、电脑等贵重物品随身携带', '只乘坐正规出租车/网约车，发票留好', '注意饮食卫生和作息，别连轴转到透支'],
      details: [
        { heading: '🗓 行程建议', items: [`第 1 天：出发→入住→熟悉周边环境`, `第 2 天起：${purpose || '公务安排'}，早晚留出通勤和休息时间`, `第 ${days} 天：提前退房、预留 2 小时到车站/机场`] },
        { heading: '🏨 住宿建议', items: [`选在办事地点或地铁沿线，${stayTier}`, '看近期评价中的隔音和交通', '优先可延迟退房/含早餐的酒店'] },
        { heading: '🎒 行前清单', items: ['身份证、车票/机票、酒店订单', '电脑、充电器、充电宝、转换头', '正装/换洗衣物、常用药'] },
        ...(info ? [{ heading: '🍜 顺路美食', items: info.foods.slice(0, 3) }] : []),
      ],
      alternatives: [{ title: '高效一天往返', desc: '时间紧可当天往返或只住一晚。', tips: [{ title: '当天往返', durationOrAmount: '1 天', keyPoint: '提前订好往返票，轻装出行' }] }],
      recordFields: { placeholder: '如：拜访客户，交通+餐饮花费 xxx 元' },
    };
  }

  function buildSceneRenovation(values, ctx) {
    const room = values.room || '客厅';
    const budgetOpt = values.budget || '舒适（6~10万）';
    const style = values.style || '简约';
    const note = String(values.note || '').trim();
    const isEco = /经济/.test(budgetOpt), isPremium = /品质/.test(budgetOpt);
    const totalRange = isEco ? '3~5 万' : isPremium ? '12 万以上' : '6~10 万';
    return {
      cardConclusion: `${room}${style}风装修：先定预算和硬装，再选主材软装`,
      cardReason: `按「${budgetOpt}」档规划，先保隐蔽工程和环保，再考虑颜值`,
      dailyTips: [
        { title: '预算拆分', durationOrAmount: totalRange, keyPoint: '硬装/主材约 45%，家具家电 30%，软装 10%，留 15% 备用金' },
        { title: '先定平面方案', durationOrAmount: '1~2 周', keyPoint: '测量尺寸、确定插座和开关位置、收纳需求' },
        { title: '主材按顺序定', durationOrAmount: '开工前', keyPoint: '瓷砖、地板、橱柜、卫浴、门窗提前选，避免拖工期' },
        { title: '盯住隐蔽工程', durationOrAmount: '水电验收时', keyPoint: '拍照留档、打压测试、防水闭水试验 24 小时' },
      ],
      safetyTips: [
        '找正规公司/施工队，签详细合同写明材料品牌型号、增项规则和工期违约',
        '水电、燃气改造必须由持证人员施工；材料选环保等级达标的产品',
        '付款分期走，不要一次付清；保留 5%~10% 尾款验收后付',
        '装修后充分通风再入住，有老人小孩孕妇更要注意甲醛'
      ],
      details: [
        { heading: '💰 预算拆分', items: [`${room}（${style}风）总预算参考 ${totalRange}`, '硬装（拆改/水电/瓦工/木工/油漆）：约 45%', '主材（瓷砖/地板/门/橱柜/卫浴/灯具）：含在硬装主材约 30%~45%', '家具家电：约 30%，软装 10%', '备用金：15%，应对增项和超支'] },
        { heading: '📋 材料清单（按空间）', items: room === '厨房' ? ['橱柜（提前定水电点位）、台面', '瓷砖、防滑地砖、美缝', '油烟机、灶具、水槽、热水器', '吊顶/铝扣板、照明、插座防水盒'] : room === '卫生间' ? ['防水涂料、地漏、花洒、马桶', '墙地砖（防滑）、浴室柜', '浴霸/暖风机、镜柜、五金挂件', '排气扇、等电位检查'] : room === '卧室' ? ['地板/木纹砖、踢脚线', '衣柜（定制或成品）、床、床垫', '窗帘、灯具、插座点位'] : ['墙漆/乳胶漆或墙布、石膏线', '地板或瓷砖、踢脚线', '开关插座、灯具、窗帘', '沙发/收纳柜等家具', '软装：地毯、挂画、绿植'] },
        { heading: '🔨 工期参考', items: ['设计+测量：1~2 周', '拆改：2~3 天', '水电改造+验收：3~5 天', '防水+贴砖：7~10 天（厨房卫生间）', '木工/油漆/安装：10~15 天', '通风散味：至少 1~2 个月再入住'] },
        { heading: '⚠️ 避坑清单', items: ['报价单看清是否漏项、材料写清品牌型号', '增项要书面确认后再做', '水电验收拍照留底，插座宁多勿少', '别盲目跟网红效果，以实用和收纳为先', ...(note ? ['你的补充：' + note] : [])] },
      ],
      alternatives: [
        { title: '轻改造（不拆墙）', desc: '预算有限时只换软装、灯具、窗帘、收纳和墙漆。', tips: [{ title: '软装升级', durationOrAmount: '3~5 天', keyPoint: '换灯/窗帘/地毯/收纳，花费小见效快' }] },
        { title: '分阶段装修', desc: '先做硬装和必要家电，软装家具入住后慢慢添。', tips: [{ title: '先住后添', durationOrAmount: '分 2 期', keyPoint: '先把预算花在隐蔽工程和使用频率高的地方' }] },
      ],
      recordFields: { placeholder: `如：${room}定了瓷砖/确认水电点位，花费 xxx 元` },
    };
  }

  function buildSceneJob(values, ctx) {
    const position = String(values.position || '').trim();
    const industry = String(values.industry || '').trim();
    const stage = values.stage || '面试准备';
    return {
      cardConclusion: `${position}${industry ? '（' + industry + '）' : ''}求职：按「${stage}」阶段推进，今天先改简历/准备 3 个高频问题`,
      cardReason: '简历对标岗位 + 高频题提前练，是拿到 offer 最直接的两步',
      dailyTips: [
        { title: '简历重点', durationOrAmount: '每天 20 分钟打磨', keyPoint: `对照${position}岗位 JD，把经历改写成「做了什么+用了什么方法+结果数字」` },
        { title: '高频面试题', durationOrAmount: '准备 5~8 题', keyPoint: '自我介绍、最有挑战的项目、为什么选择我们、你的缺点' },
        { title: '公司调研', durationOrAmount: '30 分钟', keyPoint: '了解公司业务、近期新闻和岗位要求，面试时能说出细节' },
        { title: '阶段行动', durationOrAmount: stage, keyPoint: stage === '投简历' ? '每天定量投递，记录投递进度' : stage === '笔试' ? '刷近两年真题，限时训练' : stage.includes('谈薪') ? '了解市场薪资，想好底线和期望值' : '找朋友模拟面试，录音复盘' },
      ],
      safetyTips: ['面试不交任何押金/培训费，警惕“高薪兼职”“内推收费”骗局', '核实公司资质和岗位真实性，重要信息以官方渠道为准', '签合同前看清薪资结构、试用期和社保条款'],
      details: [
        { heading: '📄 简历重点', items: [`每段经历用「动作 + 方法 + 量化结果」描述`, `把与${position}最匹配的项目/技能放最前面`, '一页纸为主，格式统一、无错别字', '针对不同岗位微调关键词'] },
        { heading: '🎤 面试题准备', items: ['自我介绍（1~2 分钟，突出匹配点）', '讲一个最有成就感的项目（背景-任务-行动-结果）', '遇到的最大困难及解决方式', '为什么选择这个岗位/公司', '反问环节：团队分工、成长路径、下一步安排'] },
        ...(stage.includes('谈薪') ? [{ heading: '💬 谈薪要点', items: ['提前了解同城同岗位薪资区间', '给出期望范围而不是死数字', '问清薪资结构、年终奖、五险一金和调薪周期'] }] : []),
        { heading: '✅ 准备清单', items: ['打印简历 2~3 份、笔和本子', '线上面试：提前测设备、网络、环境光线', '提前 15~30 分钟到，着装符合行业习惯', '准备 2~3 个反问问题'] },
      ],
      alternatives: [
        { title: '群面 / 压力面准备', desc: '提前了解无领导小组讨论和压力问题，保持冷静表达。', tips: [{ title: '群面练习', durationOrAmount: '30 分钟', keyPoint: '练习在 1 分钟内清晰表达观点' }] },
        { title: '先投递练手', desc: '把不太心仪的公司当练手，积累面试节奏。', tips: [{ title: '梯度投递', durationOrAmount: '每天 3~5 家', keyPoint: '先练手公司，再投目标公司' }] },
      ],
      recordFields: { placeholder: `如：投递 5 家${position}岗位 / 完成模拟面试，记录 xxx` },
    };
  }

  function buildSceneExam(values, ctx) {
    const subject = String(values.subject || '').trim();
    const timeRaw = String(values.examTime || '').trim();
    const daily = Math.max(15, Math.min(600, parseInt(values.dailyMinutes, 10) || 60));
    let daysLeft = parseInt(timeRaw, 10);
    const dateMatch = timeRaw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (dateMatch) {
      const target = new Date(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]));
      daysLeft = Math.ceil((target - new Date()) / 86400000);
    }
    if (!daysLeft || Number.isNaN(daysLeft) || daysLeft < 1) daysLeft = 30;
    const phase1 = Math.max(1, Math.round(daysLeft * 0.4));
    const phase2 = Math.max(1, Math.round(daysLeft * 0.35));
    const phase3 = Math.max(1, daysLeft - phase1 - phase2);
    const review = Math.max(10, Math.round(daily * 0.3));
    const learn = Math.max(10, Math.round(daily * 0.4));
    const practice = Math.max(10, daily - review - learn);
    return {
      cardConclusion: `${subject}备考还剩约 ${daysLeft} 天：按「基础→强化→冲刺」分阶段，今天先做 ${daily} 分钟`,
      cardReason: '阶段目标清晰 + 每天固定时长 + 错题复盘，比临时抱佛脚稳得多',
      dailyTips: [
        { title: '今日任务拆分', durationOrAmount: `共 ${daily} 分钟`, keyPoint: `复习旧内容 ${review} 分钟 → 学新内容 ${learn} 分钟 → 做题/错题 ${practice} 分钟` },
        { title: '错题复习', durationOrAmount: '每天 10 分钟', keyPoint: '当天记错题，隔天和周末各重做一次，只记思路和易错点' },
        { title: '阶段安排', durationOrAmount: `${daysLeft} 天`, keyPoint: `基础 ${phase1} 天打牢知识点 → 强化 ${phase2} 天专项刷题 → 冲刺 ${phase3} 天真题模拟` },
        { title: '作息与状态', durationOrAmount: '每天', keyPoint: '固定时间学习，保证睡眠，每 45 分钟起身活动' },
      ],
      safetyTips: ['别熬夜硬撑，保证睡眠和饮食，身体不适先休息', '以官方考试大纲和报名信息为准，注意报名/缴费截止时间', '压力大时适当运动或倾诉，不必和别人比进度'],
      details: [
        { heading: '🗓 阶段计划', items: [`基础阶段（前 ${phase1} 天）：过一遍大纲和教材，建立知识框架`, `强化阶段（${phase2} 天）：按章节专项刷题，整理错题本`, `冲刺阶段（${phase3} 天）：整套真题限时模拟，查漏补缺`, '最后 3 天：回归错题和高频考点，不做新难题'] },
        { heading: '📌 每日任务模板', items: [`复习旧内容 ${review} 分钟（看昨天错题/笔记）`, `新学内容 ${learn} 分钟（一次一个知识点）`, `做题与订正 ${practice} 分钟`, '睡前 3 分钟回顾今天学了什么'] },
        { heading: '📒 错题复习方法', items: ['错题只抄题干关键信息和错因', '标注「概念不清/粗心/不会」三类', '隔 1 天、3 天、7 天重做一次', '周末只看错题本'] },
      ],
      alternatives: [
        { title: '时间不够的急救版', desc: '只剩少量时间就只抓高频考点 + 真题。', tips: [{ title: '真题优先', durationOrAmount: '每天 1 套', keyPoint: '只做高频题型和错题回顾' }] },
        { title: '碎片时间版', desc: '通勤/排队时用手机背知识点或听音频。', tips: [{ title: '碎片复习', durationOrAmount: '每次 5~10 分钟', keyPoint: '只复习错题和公式' }] },
      ],
      recordFields: { placeholder: `如：${subject}学习 ${daily} 分钟，完成___，错题___道` },
    };
  }

  function buildSceneParty(values, ctx) {
    const people = Math.max(2, Math.min(100, parseInt(values.people, 10) || 6));
    const budget = values.budget || '舒适（100~200 元）';
    const occasion = values.occasion || '朋友聚餐';
    const note = String(values.note || '').trim();
    const per = /经济/.test(budget) ? 80 : /品质/.test(budget) ? 250 : 150;
    const total = people * per;
    return {
      cardConclusion: `${occasion}（${people} 人）：先定场地和菜单，提前 1 天确认人数`,
      cardReason: `人均约 ${per} 元、总预算约 ${total} 元，按「场地→菜单→流程→备用」来准备最省心`,
      dailyTips: [
        { title: '提前订场地', durationOrAmount: '提前 2~3 天', keyPoint: note.includes('家里') ? '在家办：提前打扫、准备桌椅和垃圾桶' : '餐厅要包间/大桌提前订，确认最低消费和取消规则' },
        { title: '菜单与忌口', durationOrAmount: `${people} 人`, keyPoint: '确认有没有人不吃辣、忌海鲜或过敏，按人数点菜（人均 1~1.5 道菜）' },
        { title: '流程安排', durationOrAmount: '2~3 小时', keyPoint: '人到齐先上凉菜，中间安排一个互动/游戏/蛋糕环节' },
        { title: '提前确认', durationOrAmount: '活动前一天', keyPoint: '在群里再确认人数、时间和地点，发好定位' },
      ],
      safetyTips: ['如饮酒请适量，安排不喝酒的人送喝酒的人回家，切勿酒驾', '注意食物过敏与卫生，剩菜及时冷藏；在家用火用电注意安全', ...(note ? ['你的补充：' + note] : [])],
      details: [
        { heading: '📍 场地推荐', items: note.includes('家里') ? ['客厅腾出活动区，准备零食饮料和垃圾袋', '可安排桌游/投屏电影/自制饮品'] : ['火锅/烤肉：气氛热闹，适合朋友聚餐', '家常菜馆包间：安静方便聊天', '轰趴馆/KTV：适合生日或团建', '公园露营野餐：天气好时性价比高'] },
        { heading: '🍽 菜单 / 食物方案', items: [`人数 ${people} 人，建议菜品数：凉菜 2~3 道 + 热菜 ${Math.max(4, Math.round(people * 0.8))} 道 + 主食 + 饮品 + 甜点`, '至少有 1~2 道不辣的菜和 1 道素菜', '饮料：按 1 人 2 杯准备，备些白水', '预算约 ' + total + ' 元（人均 ' + per + ' 元）'] },
        { heading: '🕒 活动流程', items: ['开始前 30 分钟到场布置', '第 0~30 分钟：迎客、上饮品和凉菜', '第 30~90 分钟：正餐 + 聊天', '第 90 分钟：蛋糕/游戏/合照', '结束：打包剩菜、AA 收账'] },
        { heading: '🔁 备用方案', items: ['有人临时不能来：提前调整人数和菜量', '下雨/场地出问题：改室内或改期', '有人忌口/过敏：单独点清淡菜'] },
      ],
      alternatives: [
        { title: '省钱居家版', desc: '在家里点外卖/自己做火锅，人均能省一半。', tips: [{ title: '居家聚会', durationOrAmount: '人均 50~80 元', keyPoint: '提前备好垃圾袋和一次性餐具' }] },
        { title: '户外野餐版', desc: '天气好时去公园野餐，轻松又出片。', tips: [{ title: '野餐', durationOrAmount: '半天', keyPoint: '带野餐垫、垃圾袋、防晒和驱蚊' }] },
      ],
      recordFields: { placeholder: `如：${occasion} ${people} 人，总花费 xxx 元，大家都玩得很开心` },
    };
  }

  function buildSceneMove(values, ctx) {
    const when = String(values.when || '').trim() || '本周';
    const home = values.home || '一居室';
    const budget = values.budget || '舒适（货拉拉/搬家师傅）';
    return {
      cardConclusion: `${when}搬家：提前 3 天打包，当天按「大件→箱子→零碎」装车`,
      cardReason: '提前断舍离和标号打包，搬家当天能省一半时间',
      dailyTips: [
        { title: '提前打包', durationOrAmount: '搬家前 3 天', keyPoint: '按房间/类别装箱，箱外写好物品和「易碎」' },
        { title: '断舍离', durationOrAmount: '每天 30 分钟', keyPoint: '不用的衣服/闲置挂二手或送人，少搬一半' },
        { title: '预约搬家车', durationOrAmount: '提前 2~3 天', keyPoint: budget.includes('经济') ? '找朋友帮忙+租小推车' : budget.includes('品质') ? '选带打包服务的搬家公司' : '预约货拉拉/搬家师傅，确认楼层和是否有电梯' },
        { title: '当天清单', durationOrAmount: '搬家日', keyPoint: '证件、钥匙、充电器、洗漱用品单独装一个「随身包」' },
      ],
      safetyTips: ['搬重物屈膝用腿发力，别直接弯腰伤腰；最好两人配合', '搬家公司先确认报价、楼层/电梯费和有无额外收费', '新居先检查水电燃气、门窗和网络，再搬入大件'],
      details: [
        { heading: '📦 打包清单', items: [`${home}：按「卧室/厨房/卫生间/杂物」分类装箱`, '每箱贴标签：物品+目标房间', '易碎品用气泡膜/旧衣物包裹', '随身包：证件、钥匙、手机、充电器、常用药、洗漱用品'] },
        { heading: '🗓 搬家前中后', items: ['前 3 天：断舍离 + 打包 + 预约搬家公司', '前一天：整理冰箱清空、确认水电燃气户号', '当天：先搬大件→箱子→零碎，最后检查一遍', '搬完：核对物品、整理新家、换锁/改密码（必要时）'] },
        { heading: '🏠 新居入住检查', items: ['检查电表水表燃气表读数拍照', '测试所有插座、水龙头、下水道、门锁', '确认 Wi-Fi 宽带是否能装', '和房东确认墙面/家具原有状况，必要时拍照留底'] },
      ],
      alternatives: [
        { title: '极简轻装版', desc: '只带必需品和重要物品，其余到新家再买。', tips: [{ title: '只带 essentials', durationOrAmount: '1 天', keyPoint: '证件、衣物、电脑和必需家具' }] },
        { title: '朋友帮忙版', desc: '找 2~3 个朋友帮忙 + 租车，成本更低。', tips: [{ title: '请朋友帮忙', durationOrAmount: '半天', keyPoint: '提前说好分工，请顿饭表示感谢' }] },
      ],
      recordFields: { placeholder: '如：搬家公司 + 打包材料花费 xxx 元，搬家完成' },
    };
  }

  function buildSceneFinance(values, ctx) {
    const goal = values.goal || '攒应急金';
    const monthly = Math.max(0, Number(values.monthly) || 1000);
    const risk = values.risk || '稳健';
    const saveRatio = risk === '进取' ? '60% 结余' : risk === '保守' ? '40% 结余' : '50% 结余';
    return {
      cardConclusion: `${goal}：每月先存 ${monthly} 元，再按「50/30/20」分配支出`,
      cardReason: '先储蓄后消费 + 留足应急金，是理财最稳的第一步',
      dailyTips: [
        { title: '先存后花', durationOrAmount: `每月 ${monthly} 元`, keyPoint: '发薪日当天先转到单独的储蓄账户' },
        { title: '记账分类', durationOrAmount: '每天 1 分钟', keyPoint: '50% 必要开支 / 30% 想要 / 20% 储蓄投资' },
        { title: '应急金', durationOrAmount: '3~6 个月生活费', keyPoint: '放在随取随用的货币基金/活期，别拿去投资' },
        { title: '风险等级', durationOrAmount: risk, keyPoint: risk === '保守' ? '以存款/货基/债券为主，不碰高风险' : risk === '进取' ? '可配置部分指数基金，但坚持定投不追涨杀跌' : '以稳健理财为主，少量指数基金定投' },
      ],
      safetyTips: [
        '投资有风险，不借钱投资、不碰“高收益保本”和陌生推荐',
        '先留应急金和必要保险保障，再考虑投资',
        '不参与刷单返利、虚拟货币等高风险项目；涉及大额决策请咨询正规持牌机构'
      ],
      details: [
        { heading: '💰 资金分配参考', items: [`每月可存 ${monthly} 元`, `储蓄投资比例：${saveRatio}`, '50% 必要开支（房租房贷、吃饭、交通）', '30% 想要（娱乐、购物、聚餐）', '20% 储蓄投资（先应急金后投资）'] },
        { heading: '📈 按目标的行动', items: goal === '还清债务' ? ['列清债务清单和利率，优先还高利率的（雪球法/雪崩法）', '停止新增分期和高息借贷', '每月固定还款额并记录进度'] : goal === '开始投资' ? ['先备足 3~6 个月应急金', '用闲钱定投指数基金，分散风险', '每季度复盘一次，不频繁操作'] : goal === '攒一笔大额' ? ['设定目标金额和日期，反推每月要存多少', '自动转账到专门子账户', '减少非必要开支，记账复盘'] : ['先算每月必要开支×（3~6）得到应急金目标', '单独账户存放，随取随用', '达成后再考虑长期投资'] },
        { heading: '🛡 避坑提醒', items: ['别碰高息借贷和“内部消息”', '不懂的产品不买', '记账 1 个月后再定预算'] },
      ],
      alternatives: [
        { title: '52 周存钱法', desc: '每周比上周多存一点，一年也能攒下一笔钱。', tips: [{ title: '每周递增存款', durationOrAmount: '从小到大', keyPoint: '先存 10 元每周递增，容易坚持' }] },
        { title: '信封预算法', desc: '把每月预算按类别分开放，花完即止。', tips: [{ title: '分账户/信封', durationOrAmount: '每月初分配', keyPoint: '餐饮、娱乐、交通各自限额' }] },
      ],
      recordFields: { placeholder: '如：今天记账，存入 xxx 元，支出 xxx 元' },
    };
  }

  function buildSceneGeneric(values, ctx) {
    const rawGoal = String(values.goal || ctx.name || '').trim() || '这个模块';
    const info = String(values.info || '').trim();
    const time = String(values.time || '').trim();
    const min = Math.max(5, Math.min(15, parseCustomParams(rawGoal + ' ' + info).minutes || 10));
    const cleanGoal = rawGoal.replace(/^(帮我|请|我想|我要|准备|给|去|把)+/, '').trim() || rawGoal;
    const vm = cleanGoal.match(/^(整理|收拾|打扫|准备|规划|学习|学|制作|修复|了解|研究|练习|练|设计|购买|采购|检查|清洗|布置|安排|写|做|办|处理)(.+)$/);
    const verb = vm ? vm[1] : '';
    const obj = (vm ? vm[2] : cleanGoal).replace(/^(一下|一个|一份|一次)/, '').trim() || cleanGoal;
    const shortObj = obj.length > 14 ? obj.slice(0, 14) : obj;
    let steps;
    if (/整理|收拾|打扫|清理|收纳|处理/.test(verb + shortObj)) {
      steps = [
        { title: `划定范围并分类（${shortObj}）`, desc: `把与「${shortObj}」相关的东西集中到桌面，按「保留 / 待处理 / 丢弃」分成 3 堆`, amountOrDuration: '5 分钟', tips: '只拿一小类出来，别一次全摊开', alternatives: ['先只整理最显眼的一小堆'] },
        { title: '逐项处理与归位', desc: '先处理「待处理」那一堆：能归档的贴标签，能丢弃的装袋，要用的放回固定位置', amountOrDuration: '10 分钟', tips: '拿不准的先放回待处理盒，别纠结', alternatives: ['只完成其中 5 分钟的一小类'] },
        { title: '复查并记录结果', desc: '拍一张前后对比/记下数量，把下一步要处理的写在记录区', amountOrDuration: '3 分钟', tips: '到点就停，明天接着下一小类', alternatives: ['只记录完成情况'] },
      ];
    } else if (/准备|规划|安排|设计|制作|写|采购|购买/.test(verb + shortObj)) {
      steps = [
        { title: `明确「${shortObj}」的目标与标准`, desc: '写下完成后要达到的 1~2 条可检查标准，列出已有资源和缺口', amountOrDuration: '5 分钟', tips: '标准越具体越容易执行', alternatives: ['只写 1 条最核心标准'] },
        { title: '列出关键步骤并先完成第一步', desc: `把「${shortObj}」拆成 3 个步骤，先完成最容易启动的第 1 步并存好进度`, amountOrDuration: `${min} 分钟`, tips: '一次只做一步，做完打勾', alternatives: ['只做 5 分钟最小版本'] },
        { title: '检查缺漏并确定下一步', desc: '对照标准检查还差什么，写下一个具体动作和时间点', amountOrDuration: '5 分钟', tips: '下一步要能在 15 分钟内开始', alternatives: ['请朋友帮你检查一遍'] },
      ];
    } else {
      steps = [
        { title: `收集「${shortObj}」的关键信息`, desc: '用 3 个问题了解它：要解决什么、需要什么条件、常见坑是什么', amountOrDuration: '5 分钟', tips: '只查 3 条可靠信息，别陷入刷资料', alternatives: ['问一位有经验的朋友'] },
        { title: '完成一个最小实践', desc: `围绕「${shortObj}」动手做一次 5~15 分钟的尝试，记录结果`, amountOrDuration: `${min} 分钟`, tips: info ? `已考虑限制：${info}` : '先开始，不求完美', alternatives: ['只做 5 分钟体验版'] },
        { title: '复盘并记录下一步', desc: '写下做成了什么、卡在哪里，明天优先解决最小障碍', amountOrDuration: '3 分钟', tips: '只写 1 个卡点', alternatives: ['说给朋友听一遍'] },
      ];
    }
    return {
      cardConclusion: `「${shortObj}」${min + 8} 分钟最小闭环：${steps.map(st => st.title).join(' → ')}`,
      cardReason: verb ? `按「${verb}」类任务拆成 3 个 5~15 分钟的可执行步骤，先完成第一天的小目标` : '把目标拆成有先后顺序的 3 个小步骤，今天只做能完成的部分',
      tasks: steps,
      dailyTips: steps.map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.desc })),
      keyPrompts: [`完成「${shortObj}」的最低标准是什么？`, '今天只做哪一步就能算有进展？', '卡住时能不能再缩小一半？'],
      examples: [`把「${shortObj}」拆成 3 步，今天只完成第 1 步并打勾`],
      safetyTips: ['涉及健康、法律、财务等重大决定时，请咨询专业人员', '量力而行，别一次投入太多时间或金钱', '计划要留出缓冲，偶尔没做到也别放弃'],
      details: [
        { heading: '🎯 目标拆解', items: [`目标对象：${shortObj}${info ? '；限制：' + info : ''}`, time ? `时间：${time}` : `今日投入：约 ${min + 8} 分钟`, '完成标准：三步都打勾或完成第一步并记录卡点'] },
        { heading: '🧭 下一步行动', items: steps.map((t, i) => `${i + 1}. ${t.title}（${t.amountOrDuration}）：${t.desc}`) },
        { heading: '🔁 如果卡住了', items: ['把任务再缩小一半，只做 5 分钟', '换个时间段或找个同伴一起', '写下卡在哪里，先解决最小障碍'] },
      ],
      alternatives: [
        { title: '更简单的起点', desc: '把第一步缩短到 5 分钟，先建立惯性。', tips: [{ title: '5 分钟起步', durationOrAmount: '5 分钟', keyPoint: '只做最简单的那一步' }] },
        { title: '找人一起', desc: '找朋友/同事监督或一起做，更容易坚持。', tips: [{ title: '结伴行动', durationOrAmount: '每周 1 次', keyPoint: '互相打卡，分享进度' }] },
      ],
      visualization: { type: 'tasks', title: '今日步骤完成进度', note: '勾选任务，近 7 天自动记录' },
      metrics: { items: [{ label: '今日任务', value: '3 项' }, { label: '总时长', value: `${min + 8} 分钟` }, { label: '周期', value: time || '按自己的节奏' }], dailyTarget: 3, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：完成「${shortObj}」第一步，用了 ___ 分钟，下一步是 ___` },
    };
  }

  const SCENE_BUILDERS = {
    '旅游出行': buildSceneTravel,
    '出差': buildSceneBusinessTrip,
    '装修': buildSceneRenovation,
    '求职面试': buildSceneJob,
    '备考计划': buildSceneExam,
    '聚会': buildSceneParty,
    '搬家': buildSceneMove,
    '理财': buildSceneFinance,
    '通用规划': buildSceneGeneric,
  };

  function buildScenePlan(def, values, ctx) {
    const cleanValues = {};
    (def.slots || []).forEach(s => {
      let v = values[s.key];
      if (v === undefined || v === null || v === '') v = s.default !== undefined ? s.default : '';
      cleanValues[s.key] = String(v);
    });
    const missing = (def.slots || []).filter(s => s.required && !String(values[s.key] || '').trim());
    if (!ctx.submitted || missing.length) {
      const needLabels = (missing.length ? missing : (def.slots || [])).map(s => s.label.replace(/（.*?）/g, '').replace(/（/g, '').replace(/[？?！!。]+$/g, ''));
      const needText = needLabels.slice(0, 4).join('、');
      return Object.assign({
        type: 'scene', sceneKey: def.key, sceneLabel: def.label, generated: false,
        slots: def.slots, sceneValues: cleanValues,
        cardConclusion: ctx.submitted ? `请先填写：${needText}` : `先确认${needText}，马上生成「${ctx.name}」专属方案`,
        cardReason: '填写关键信息后，这里会变成完整的分栏方案（清单 / 步骤 / 预算 / 注意事项）',
        dailyTips: [
          { title: '第 1 步：填关键信息', durationOrAmount: '1 分钟', keyPoint: '在弹窗顶部补充信息里填好，点「生成方案」' },
          { title: '第 2 步：查看完整方案', durationOrAmount: '按需调整', keyPoint: '生成后可改条件重新生成，也可换一套备选' },
          { title: '第 3 步：记录执行', durationOrAmount: '完成后 1 分钟', keyPoint: '在底部记录打卡、备注和花费' },
        ],
        safetyTips: ['涉及出行、装修、消费等重要决定，请以官方最新信息和正规渠道为准'],
        details: [{ heading: '说明', items: ['填写顶部关键信息并点击「生成方案」后，这里会替换为专属分栏方案。'] }],
        alternatives: [],
        recordFields: { placeholder: '完成相关事项后在这里记一笔…' },
      }, { icon: def.icon, color: def.color });
    }
    const builder = SCENE_BUILDERS[def.key] || buildSceneGeneric;
    const body = builder(cleanValues, ctx);
    return Object.assign({
      type: 'scene', sceneKey: def.key, sceneLabel: def.label, generated: true,
      slots: def.slots, sceneValues: cleanValues,
      icon: def.icon, color: def.color,
    }, body);
  }

  /* ---------- 统一引擎：把各模板输出规整为统一 CustomModulePlan 结构 ---------- */
  function finalizeCustomPlan(plan, meta) {
    const p = plan || {};
    const m = meta || {};
    const name = p.name || m.name || '我的模块';
    const userGoal = String(m.userGoal || p.userGoal || (m.text || '') || name).trim();
    const conclusion = p.conclusion || p.cardConclusion || `今天先完成「${name}」的最小一步`;
    p.title = p.title || name;
    p.name = name;
    p.subtitle = p.subtitle || (p.type === 'scene' ? ((p.sceneLabel || '规划') + ' · 专属方案') : ((p.category || '日常') + ' · 每日行动建议'));
    p.userGoal = userGoal;
    p.conclusion = conclusion;
    p.cardConclusion = conclusion;

    // reasons：2~4 条，必须引用用户输入
    const reasons = Array.isArray(p.reasons) ? p.reasons.filter(Boolean).slice(0, 4) : [];
    if (reasons.length < 2) {
      const base = [];
      base.push(`你提到「${userGoal}」，已按「${p.category || '通用'}」方向生成方案`);
      if (p.cardReason) base.push(p.cardReason);
      const srcForReason = (Array.isArray(p.tasks) && p.tasks.length) ? p.tasks : (Array.isArray(p.dailyTips) ? p.dailyTips : []);
      if (srcForReason.length) base.push(`具体拆成 ${srcForReason.length} 项：${srcForReason.slice(0, 3).map(t => t.title).filter(Boolean).join('、')}`);
      if (m.extra) base.push('已按补充条件调整：' + m.extra);
      const merged = reasons.concat(base).filter((v, i, a) => a.indexOf(v) === i);
      p.reasons = merged.slice(0, 4);
    } else {
      p.reasons = reasons;
    }
    if (p.reasons.length < 2) p.reasons.push('按你的目标与限制条件生成，可随时调整或换一套');

    // tasks：统一结构 { title, desc, amountOrDuration, tips, alternatives, done }
    if (!Array.isArray(p.tasks) || !p.tasks.length) {
      const src = Array.isArray(p.dailyTips) ? p.dailyTips : [];
      p.tasks = src.map(t => ({
        title: t.title || '今日任务',
        desc: t.keyPoint || '',
        amountOrDuration: t.durationOrAmount || '15 分钟',
        tips: t.keyPoint || '',
        alternatives: Array.isArray(t.alternatives) ? t.alternatives : [],
      }));
    }
    if (!p.tasks.length) {
      p.tasks = [
        { title: '确定今天的最小目标', desc: `明确「${name}」今天要做成什么`, amountOrDuration: '5 分钟', tips: '写下一句话即可', alternatives: [] },
        { title: '完成第一步行动', desc: `开始做「${name}」最容易的一步`, amountOrDuration: '10 分钟', tips: '先开始，不求完美', alternatives: [] },
        { title: '记录结果', desc: '完成后在下方记一笔', amountOrDuration: '2 分钟', tips: '写一句做了什么', alternatives: [] },
      ];
    }
    p.tasks = p.tasks.map((t, i) => Object.assign({
      title: t.title || ('任务 ' + (i + 1)),
      desc: t.desc || t.tips || '',
      amountOrDuration: t.amountOrDuration || t.durationOrAmount || '10 分钟',
      tips: t.tips || t.desc || '',
      alternatives: Array.isArray(t.alternatives) ? t.alternatives.map(a => String(a)) : [],
      done: false,
    }, { done: false }));
    if (!Array.isArray(p.dailyTips) || !p.dailyTips.length) {
      p.dailyTips = p.tasks.map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.desc || t.tips }));
    }

    if (!Array.isArray(p.safetyTips) || !p.safetyTips.length) {
      p.safetyTips = ['量力而行，身体不适或遇到不确定的专业问题请咨询医生/专业人员'];
    }
    if (!Array.isArray(p.alternatives) || !p.alternatives.length) {
      p.alternatives = [
        { title: '缩短版', desc: '把每项任务时间减半，只保留最容易开始的两项。', tips: p.tasks.slice(0, 2).map(t => ({ title: t.title, durationOrAmount: '5~10 分钟', keyPoint: t.tips || t.desc })) },
        { title: '换个时间', desc: '换到精力更好的时段来做，效果更好。', tips: p.tasks.slice(0, 2).map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration || '10 分钟', keyPoint: t.tips || t.desc })) },
      ];
    }

    // metrics / visualization
    if (!p.metrics || typeof p.metrics !== 'object') p.metrics = { items: [] };
    if (!Array.isArray(p.metrics.items)) p.metrics.items = [];
    if (!p.metrics.dailyTarget) p.metrics.dailyTarget = p.tasks.length;
    if (!p.metrics.unit) p.metrics.unit = '项';
    if (!p.metrics.track) p.metrics.track = 'tasks';
    if (!p.metrics.items.length) {
      const c = p.category || '';
      if (c === '运动') p.metrics.items = [{ label: '训练动作', value: `${p.tasks.length} 个` }, { label: '完成方式', value: '按组次勾选完成' }];
      else if (c === '宠物') p.metrics.items = [{ label: '照护事项', value: `${p.tasks.length} 项` }, { label: '频率', value: '每天' }, { label: '重点观察', value: '精神 · 食欲 · 排便' }];
      else if (c === '学习') p.metrics.items = [{ label: '今日时长', value: '按任务执行' }, { label: '任务数', value: `${p.tasks.length} 项` }, { label: '复习节奏', value: '当天 + 隔天 + 周末' }];
      else if (c === '健康用药') p.metrics.items = [{ label: '服用频率', value: '按医嘱 / 每天' }, { label: '提醒要点', value: '固定时间 · 餐后 · 不漏服' }];
      else if (c === '植物') p.metrics.items = [{ label: '今日任务', value: `${p.tasks.length} 项` }, { label: '浇水原则', value: '见干见湿 · 浇则浇透' }];
      else if (c === '家务事务') p.metrics.items = [{ label: '今日任务', value: `${p.tasks.length} 项` }, { label: '原则', value: '10~15 分钟见好就收' }];
      else if (c === '睡眠放松') p.metrics.items = [{ label: '今日任务', value: `${p.tasks.length} 项` }, { label: '核心目标', value: '固定时间 · 放下手机' }];
      else if (c === '旅游出行') p.metrics.items = [{ label: '今日任务', value: `${p.tasks.length} 项` }, { label: '重点', value: '美食 · 住宿 · 行程 · 清单' }];
      else p.metrics.items = [{ label: '今日任务', value: `${p.tasks.length} 项` }, { label: '目标', value: '全部勾选即完成' }];
    }

    // library：来自 details 的可搜索清单/资料库
    if (!Array.isArray(p.library)) p.library = [];
    if (p.library.length === 0) {
      const details = Array.isArray(p.details) ? p.details : [];
      details.forEach(sec => (sec.items || []).forEach(it => {
        const s = String(it);
        const idx = s.indexOf('：');
        p.library.push({
          category: sec.heading || '清单',
          title: idx > 0 ? s.slice(0, idx) : s.slice(0, 16),
          desc: idx > 0 ? s.slice(idx + 1) : s,
          keywords: ((sec.heading || '') + ' ' + s).toLowerCase(),
        });
      }));
      if (p.category === '运动') {
        const seen = new Set(p.library.map(x => x.title));
        FITNESS_LIBRARY.forEach(ex => {
          if (seen.has(ex.name)) return;
          p.library.push({ category: '动作库 · ' + ex.group, title: ex.name, desc: `${ex.reps} · ${(ex.cues || []).join('；')}`, keywords: (ex.name + ' ' + ex.group + ' ' + (ex.cues || []).join(' ')).toLowerCase() });
        });
      }
      if (!p.library.length) {
        p.library.push({ category: '说明', title: name, desc: conclusion, keywords: name.toLowerCase() });
      }
    }

    if (!p.recordFields || !p.recordFields.placeholder) p.recordFields = { placeholder: '记录今天完成了什么…' };
    if (!Array.isArray(p.keyPrompts) || !p.keyPrompts.length) {
      p.keyPrompts = p.tasks.slice(0, 3).map(t => `执行「${t.title}」时：${t.tips || t.desc || '按要点完成'}`.slice(0, 80));
    }
    if (!Array.isArray(p.examples) || !p.examples.length) {
      p.examples = p.tasks.slice(0, 2).map(t => `${t.title}：${(t.desc || t.tips || '').slice(0, 60)}`);
    }
    if (!p.parsed || typeof p.parsed !== 'object') {
      p.parsed = { raw: userGoal, inferred: ['已按模块默认参数生成'], defaults: ['已按「' + (p.category || name) + '」默认规则生成'] };
    }
    if (!p.visualization || typeof p.visualization !== 'object') {
      p.visualization = { type: 'tasks', title: '今日完成进度与近 7 天趋势', note: '勾选任务或打卡后自动更新' };
    }
    if (!Array.isArray(p.sourceNotes)) p.sourceNotes = [];
    if (p.tasks.length > 6) p.tasks = p.tasks.slice(0, 6);
    const now = new Date().toISOString();
    p.createdAt = p.createdAt || now;
    p.updatedAt = now;
    p.planVersion = 2;
    return p;
  }

  // 自然语言目标 → 场景槽位（如“旅游成都3天舒适美食”）
  function parseSceneGoalValues(sceneKey, text) {
    const t = String(text || '').trim();
    const v = {};
    if (!t) return v;
    if (sceneKey === '旅游出行' || sceneKey === '出差') {
      const info = findTravelCity(t);
      if (info) v.destination = info.city;
      else {
        const m = t.match(/(?:去|到|目的地[:：]?)\s*([一-龥]{2,6})/);
        if (m) v.destination = m[1];
      }
      const d = t.match(/(\d{1,2})\s*天/); if (d) v.days = d[1];
      if (/经济|穷游|省钱/.test(t)) v.budget = '经济';
      else if (/品质|高端|奢华|豪华/.test(t)) v.budget = '品质';
      else if (/舒适|中等/.test(t)) v.budget = '舒适';
      const ss = [];
      if (/美食|吃/.test(t)) ss.push('美食');
      if (/自然|风景|户外|山水/.test(t)) ss.push('自然');
      if (/人文|历史|文化|博物馆/.test(t)) ss.push('人文');
      if (/亲子|带娃|孩子/.test(t)) ss.push('亲子');
      if (/情侣|对象|两人/.test(t)) ss.push('情侣');
      if (/独自|一个人/.test(t)) ss.push('独自');
      if (ss.length) v.style = ss.join('·');
      if (sceneKey === '出差' && /客户|开会|会议|培训|洽谈/.test(t)) v.purpose = t.match(/客户|开会|会议|培训|洽谈/)[0];
    } else if (sceneKey === '装修') {
      const r = t.match(/全屋|客厅|卧室|厨房|卫生间|阳台/); if (r) v.room = r[0];
      if (/经济|省钱|便宜/.test(t)) v.budget = '经济（3~5万）';
      else if (/品质|高端/.test(t)) v.budget = '品质（12万+）';
      else if (/舒适|中等/.test(t)) v.budget = '舒适（6~10万）';
      const s = t.match(/简约|北欧|奶油风?|原木|新中式|工业风?/); if (s) v.style = s[0].replace(/风$/, '');
      if (/老房|翻新/.test(t)) v.note = '老房翻新';
    } else if (sceneKey === '求职面试') {
      if (/投简历|改简历/.test(t)) v.stage = '投简历';
      else if (/笔试/.test(t)) v.stage = '笔试';
      else if (/hr|谈薪|offer/i.test(t)) v.stage = 'HR面 / 谈薪';
      else if (/面试/.test(t)) v.stage = '面试准备';
      const m = t.replace(/求职|面试|找工作|准备|简历|校招|社招|跳槽|面试题|/g, '').trim();
      if (m) v.position = m.slice(0, 12);
    } else if (sceneKey === '备考计划') {
      const d = t.match(/(\d{1,3})\s*天/); if (d) v.examTime = d[1] + '天';
      const mm = t.match(/(\d{1,3})\s*分钟/); if (mm) v.dailyMinutes = mm[1];
      const subj = t.replace(/(备考|考试|计划|每天|\d+\s*天|\d+\s*分钟)/g, '').trim();
      if (subj) v.subject = subj.slice(0, 14);
    } else if (sceneKey === '聚会') {
      const p = t.match(/(\d{1,2})\s*(?:人|位)/); if (p) v.people = p[1];
      if (/经济|便宜|省/.test(t)) v.budget = '经济（100 元内）';
      else if (/品质|高端/.test(t)) v.budget = '品质（200 元+）';
      else if (/舒适|中等/.test(t)) v.budget = '舒适（100~200 元）';
      if (/生日/.test(t)) v.occasion = '生日派对';
      else if (/家庭|家人/.test(t)) v.occasion = '家庭聚会';
      else if (/团建|同事/.test(t)) v.occasion = '同事团建';
      else if (/朋友|聚餐/.test(t)) v.occasion = '朋友聚餐';
    } else if (sceneKey === '搬家') {
      const h = t.match(/合租|单间|一居室|两居室|三居室/);
      if (h) v.home = h[0] === '单间' ? '合租单间' : h[0];
      if (/经济|自己搬/.test(t)) v.budget = '经济（自己搬）';
      else if (/品质|打包/.test(t)) v.budget = '品质（全程打包服务）';
      else if (/舒适|货拉拉/.test(t)) v.budget = '舒适（货拉拉/搬家师傅）';
      const w = t.match(/本周[一二三四五六日天]?|下周[一二三四五六日天]?|月底|周末/); if (w) v.when = w[0];
    } else if (sceneKey === '理财') {
      if (/应急/.test(t)) v.goal = '攒应急金';
      else if (/还债|负债|还款/.test(t)) v.goal = '还清债务';
      else if (/投资|基金|股票/.test(t)) v.goal = '开始投资';
      else if (/大额|买房|存一笔/.test(t)) v.goal = '攒一笔大额';
      const m = t.match(/(?:每月|月存|存)\s*(\d{2,6})/); if (m) v.monthly = m[1];
      if (/保守/.test(t)) v.risk = '保守';
      else if (/进取|激进/.test(t)) v.risk = '进取';
      else if (/稳健/.test(t)) v.risk = '稳健';
    } else if (sceneKey === '通用规划') {
      v.goal = t;
      const mm = t.match(/(\d{1,3})\s*分钟/); if (mm) v.info = `每天 ${mm[1]} 分钟`;
    }
    return v;
  }

  function buildCustomModulePlan(input) {
    let name = '', category = 'auto', extra = '';
    const inputObj = (input && typeof input === 'object') ? input : {};
    if (typeof input === 'string') name = input.trim();
    else if (inputObj) {
      name = String(inputObj.name || '').trim();
      category = String(inputObj.category || 'auto').trim();
      extra = String(inputObj.extra || '').trim();
    }
    if (!name) name = '我的习惯';
    const submitted = !!(inputObj.prompts && typeof inputObj.prompts === 'object');
    const promptValues = submitted ? inputObj.prompts : {};
    const text = (name + ' ' + extra).trim();
    const params = parseCustomParams(text);

    // ① 先做类型分流：场景规划型（旅游/装修/求职/备考/聚会/出差/搬家/理财/未识别新词）
    const habitExplicit = CUSTOM_PLAN_CATEGORIES.some(c => c.key === category);
    let sceneDef = null;
    sceneDef = SCENE_PLAN_REGISTRY.find(d => d.key === category) || null;
    if (!sceneDef && !habitExplicit) {
      if (category === '其他') sceneDef = SCENE_PLAN_REGISTRY.find(d => d.generic) || null;
      else if (category === 'auto' || !category) sceneDef = detectSceneTemplate(text);
    }
    const finishScene = (def) => {
      let values = promptValues;
      let submittedNow = submitted;
      // 未识别新词 → 通用最小闭环模板直接生成（不空白），同时仍保留可选的补充目标表单
      if (def.generic && !submitted) {
        values = { goal: (inputObj.userGoal || name), info: extra || '', time: '' };
        submittedNow = true;
      }
      // 场景已从名称/需求中解析出必填槽位（如“准备产品经理面试”）→ 直接生成，不必再填表
      if (!def.generic && !submittedNow) {
        const autoVals = parseSceneGoalValues(def.key, text);
        const requiredFilled = (def.slots || []).filter(sl => sl.required).every(sl => String(autoVals[sl.key] || '').trim());
        if (requiredFilled && Object.keys(autoVals).length) {
          values = autoVals;
          submittedNow = true;
        }
      }
      const plan = buildScenePlan(def, values, { name, extra, submitted: submittedNow });
      const now = new Date().toISOString();
      const base = {
        name, category: def.key, icon: def.icon || 'star', color: def.color || '#0E7490',
        keywords: (def.keys || []).filter(k => text.includes(k)).slice(0, 6),
        extra,
        createdAt: now, updatedAt: now,
      };
      const userGoal = inputObj.userGoal || (Object.values(values).filter(Boolean).join(' ').trim() || extra || name);
      const merged = Object.assign({}, plan, base, { name, category: def.key, icon: def.icon || plan.icon || 'star', color: def.color || plan.color || '#0E7490', createdAt: now, updatedAt: now });
      return finalizeCustomPlan(merged, { name, userGoal, text, extra });
    };
    if (sceneDef) return finishScene(sceneDef);

    // ①.5 小宠/异宠环境布置（仓鼠笼、兔笼、鸟笼、鱼缸等）：按物种给环境与禁忌
    if (/仓鼠|兔子|兔兔|豚鼠|荷兰猪|龙猫|鹦鹉|小鸟|鸟笼|乌龟|刺猬|蜥蜴|守宫|鱼缸|小宠/.test(text) && /笼|窝|缸|箱|环境|布置|垫料|跑轮|造景|饲养/.test(text)) {
      const body = customPlanSmallPet({ text, params });
      const now = new Date().toISOString();
      const merged = Object.assign({
        type: 'habit', name, category: '宠物', icon: 'heart', color: '#C77BC4',
        keywords: ['宠物', '小宠', '环境布置'], altIndex: 0, createdAt: now, updatedAt: now,
      }, body, { name, category: '宠物', icon: 'heart', color: '#C77BC4', createdAt: now, updatedAt: now });
      return finalizeCustomPlan(merged, { name, userGoal: inputObj.userGoal || text, text, extra });
    }

    // ② 日常习惯型：沿用原有“关键词→固定今日建议”
    let cat = CUSTOM_PLAN_CATEGORIES.find(c => c.key === category);
    if (!cat && (category === 'auto' || !category)) cat = detectCustomCategory(text);
    if (!cat) {
      // 未识别的新词 → 通用规划场景（先轻量补充：想让这个模块帮你解决什么）
      const genDef = SCENE_PLAN_REGISTRY.find(d => d.generic);
      return finishScene(genDef);
    }

    // 整理类但对象不是房间/桌面（如整理邮票/文件/玩具）→ 走对象化最小闭环，不复用“收拾房间”模板
    if (cat.key === '家务事务' && /整理|收拾|收纳/.test(text) && !/房间|桌面|床|客厅|厨房|卧室|衣柜|阳台|地面|洗碗|洗衣|拖地|杂物|抽屉|玄关|卫生间|全屋|桌面/.test(text) && /邮票|卡片|书籍|书本|文件|资料|票据|玩具|工具|收藏|首饰|化妆品|数据线|电脑文件|纸质/.test(text)) {
      const genDef = SCENE_PLAN_REGISTRY.find(d => d.generic);
      if (genDef) return finishScene(genDef);
    }
    let body;
    switch (cat.key) {
      case '宠物': body = customPlanPet({ text, params }); break;
      case '健康用药': body = customPlanMedicine({ text, params }); break;
      case '学习': body = customPlanStudy({ text, params }); break;
      case '运动': body = customPlanSport({ text, params }); break;
      case '植物': body = customPlanPlant({ text, params }); break;
      case '饮食饮水': body = customPlanDiet({ text, params }, /喝水|饮水|多喝水|八杯水/.test(text) || (params.noSugar === false && /水/.test(name) && !/水果|控糖|减脂|减肥|早餐|饮食/.test(text))); break;
      case '家务事务': body = customPlanChores({ text, params }); break;
      case '睡眠放松': body = customPlanSleep({ text, params }); break;
      default: {
        const min = params.minutes || 15;
        body = {
          cardConclusion: `今天先完成「${name}」的最小版本，${min} 分钟就够`,
          cardReason: '先开始比追求完美更重要，完成一次就能形成惯性',
          dailyTips: [
            { title: '最小可执行版', durationOrAmount: `${min} 分钟`, keyPoint: `只做「${name}」最容易开始的那一步` },
            { title: '固定触发点', durationOrAmount: params.freq || '每天同一时间', keyPoint: '绑定在一个已有习惯之后（如早饭后、睡前）' },
            { title: '完成就记录', durationOrAmount: '1 分钟', keyPoint: '完成后在下面写下做了什么，给自己一个正反馈' },
          ],
          safetyTips: [
            '量力而行，身体不适或出现疼痛时先暂停',
            '涉及用药、疾病、宠物安全等专业问题，请咨询医生/兽医',
            '目标小一点更容易坚持，别因为一天没做就放弃'
          ],
          details: [
            { heading: '怎么做', items: [`第 1 步：把「${name}」拆成最简单的一步`, '第 2 步：定时 10~15 分钟，只做这一步', '第 3 步：做完在下方记录，明天继续'] },
            { heading: '坚持技巧', items: ['绑定固定时间和场景', '前一天晚上准备好东西', '允许自己偶尔中断，第二天接着来'] },
          ],
          alternatives: [
            { title: '缩短到 5 分钟', desc: '实在没时间，只做 5 分钟版本也算完成。', tips: [{ title: '5 分钟迷你版', durationOrAmount: '5 分钟', keyPoint: '只做最简单的开头一步' }] },
            { title: '换个时间段', desc: '早上没时间就改到中午或睡前，固定下来。', tips: [{ title: '换到晚上', durationOrAmount: '10 分钟', keyPoint: '睡前完成并记录' }] },
          ],
          recordFields: { placeholder: `如：完成了「${name}」…` },
        };
      }
    }
    const now = new Date().toISOString();
    const merged = Object.assign({
      type: 'habit',
      name,
      category: cat.key,
      icon: cat.icon || 'star',
      color: cat.color || '#0E7490',
      keywords: (cat.keys || []).filter(k => text.includes(k)).slice(0, 6),
      cardConclusion: '',
      cardReason: '',
      dailyTips: [],
      safetyTips: [],
      details: [],
      alternatives: [],
      recordFields: { placeholder: '记录今天完成了什么…' },
      altIndex: 0,
      createdAt: now,
      updatedAt: now,
    }, body, {
      name,
      category: cat.key,
      icon: cat.icon || 'star',
      color: cat.color || '#0E7490',
      keywords: (cat.keys || []).filter(k => text.includes(k)).slice(0, 6),
      createdAt: now,
      updatedAt: now,
    });
    return finalizeCustomPlan(merged, { name, userGoal: inputObj.userGoal || text, text, extra });
  }

  /* ==========================================================================
     职业自适应默认模块：OccupationPreset + 预置 CustomModulePlan
     ========================================================================== */
  const OCCUPATION_PRESETS = [
    { id: 'office', name: '上班族', icon: 'check', color: '#4C8C7A', desc: '通用待办、日程与健康提醒',
      moduleOrder: ['tasks', 'memo', 'work', 'sleep', 'weather', 'meals', 'fitness', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      cardOrder: ['tasks', 'preset:day_plan', 'preset:weekly_review', 'preset:desk_health', 'memo', 'work', 'sleep', 'weather', 'meals', 'fitness', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'work', 'sleep', 'weather', 'meals', 'fitness'],
      tasksTemplate: [{ title: '列出今天最重要的 3 件事', priority: 1 }, { title: '处理未读消息与邮件', priority: 2 }, { title: '下班前整理明日计划', priority: 2 }] },
    { id: 'freelance', name: '自由职业', icon: 'star', color: '#8A6BA8', desc: '自我管理、专注块与任务安排',
      moduleOrder: ['tasks', 'memo', 'fitness', 'meals', 'entertainment', 'weather', 'sleep', 'work', 'sports', 'medicine', 'period', 'wardrobe'],
      cardOrder: ['tasks', 'preset:day_plan', 'preset:weekly_review', 'preset:freelance_focus', 'memo', 'fitness', 'meals', 'entertainment', 'weather', 'sleep', 'work', 'sports', 'medicine', 'period', 'wardrobe'],
      defaultEnabled: ['tasks', 'memo', 'fitness', 'meals', 'entertainment', 'weather', 'sleep'],
      tasksTemplate: [{ title: '确定今天唯一最重要的一件事', priority: 1 }, { title: '安排 1~2 个深度工作专注块', priority: 2 }, { title: '整理项目进度与明日计划', priority: 3 }] },
    { id: 'other', name: '其他 / 自定义', icon: 'star', color: '#0E7490', desc: '通用模板，所有模块自由开关',
      moduleOrder: ['tasks', 'preset:day_plan', 'preset:weekly_review', 'memo', 'work', 'weather', 'sleep', 'meals', 'fitness', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      cardOrder: ['tasks', 'memo', 'work', 'weather', 'sleep', 'meals', 'fitness', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'work', 'weather', 'sleep', 'meals', 'fitness'],
      tasksTemplate: [{ title: '写下今天想完成的一件事', priority: 1 }, { title: '整理备忘录里的待办项', priority: 2 }] },
    { id: 'teacher', name: '老师', icon: 'school', color: '#60798C', desc: '课表、备课批改与护嗓久站提醒',
      moduleOrder: ['work', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'medicine', 'meals', 'sports', 'period', 'wardrobe', 'entertainment'],
      cardOrder: ['work', 'preset:prepare_lesson', 'preset:classroom_mgmt', 'preset:teacher_health', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'medicine', 'meals', 'sports', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['work', 'tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [
        { title: '备课 20 分钟', priority: 1 },
        { title: '批改作业 15 分钟', priority: 2 },
        { title: '检查明日课件与教具', priority: 2 },
      ] },
    { id: 'student', name: '学生', icon: 'note', color: '#4C8C7A', desc: '课表、作业考试、论文查找与学习专注',
      moduleOrder: ['work', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'entertainment', 'sports', 'medicine', 'period', 'wardrobe'],
      cardOrder: ['work', 'preset:paper_search', 'preset:exam_plan', 'preset:study_focus', 'preset:exam_countdown', 'tasks', 'memo', 'sleep', 'weather', 'fitness', 'meals', 'entertainment', 'sports', 'medicine', 'period', 'wardrobe'],
      defaultEnabled: ['work', 'tasks', 'memo', 'sleep', 'weather', 'fitness'],
      tasksTemplate: [
        { title: '完成今日作业（先列清单）', priority: 1 },
        { title: '整理考试/截止日期倒计时', priority: 2 },
        { title: '预习明日课程 15 分钟', priority: 3 },
      ] },
    { id: 'lawyer', name: '律师', icon: 'note', color: '#5C7A8A', desc: '案件待办、法规判例检索与文书清单',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'work', 'fitness', 'meals', 'medicine', 'period', 'wardrobe', 'sports', 'entertainment'],
      cardOrder: ['tasks', 'preset:case_timeline', 'preset:law_search', 'preset:doc_checklist', 'preset:case_todos', 'memo', 'sleep', 'weather', 'work', 'fitness', 'meals', 'medicine', 'period', 'wardrobe', 'sports', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather'],
      tasksTemplate: [
        { title: '整理 1 个案件时间线', priority: 1 },
        { title: '核对 1 个截止日/期限', priority: 1 },
        { title: '检查证据清单是否完整', priority: 2 },
      ] },
    { id: 'researcher', name: '科研工作者', icon: 'sun', color: '#6B57D6', desc: '领域动态、文献笔记与实验写作',
      moduleOrder: ['tasks', 'memo', 'sleep', 'weather', 'meals', 'fitness', 'work', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      cardOrder: ['tasks', 'preset:field_watch', 'preset:research_write', 'preset:lit_notes', 'preset:focus_block', 'memo', 'sleep', 'weather', 'meals', 'fitness', 'work', 'sports', 'medicine', 'period', 'wardrobe', 'entertainment'],
      defaultEnabled: ['tasks', 'memo', 'sleep', 'weather', 'meals'],
      tasksTemplate: [
        { title: '读 1 篇摘要并记 3 条笔记', priority: 1 },
        { title: '整理 1 个待验证问题', priority: 2 },
        { title: '推进实验/写作 30 分钟', priority: 2 },
      ] },
  ];

  // 配置补全：occupationId 与首页欢迎语模板
  OCCUPATION_PRESETS.forEach(o => {
    o.occupationId = o.id;
    const tmpl = {
      teacher: '{name}老师，今天 {slots} 节课，{pending} 项待办',
      student: '{name}同学，今天 {slots} 节课，{pending} 项待办',
      lawyer: '{name}律师，今天 {pending} 项案件待办',
      researcher: '{name}，今天 {pending} 项科研待办',
      freelance: '{name}，今天有 {pending} 项待办',
      office: '{greeting}，{name}，今天 {pending} 项待办',
      other: '{greeting}，{name}，今天 {pending} 项待办',
    };
    o.welcomeTemplate = tmpl[o.id] || '{greeting}，{name}';
  });

  function getOccupationPreset(id) {
    return OCCUPATION_PRESETS.find(o => o.id === id) || OCCUPATION_PRESETS.find(o => o.id === 'office');
  }

  function buildOccupationGreeting(state) {
    const preset = getOccupationPreset(state.occupationId || 'office');
    const name = String(state.userName || '朋友').trim();
    const baseName = name.replace(/同学$/, '');
    const pending = Array.isArray(state.tasks) ? state.tasks.filter(t => !t.done).length : 0;
    let slots = 0;
    try { slots = buildWorkPlan(state.work).todaySlots.length; } catch (_) {}
    const hour = new Date().getHours();
    const greeting = hour < 5 ? '这么晚还没休息' : hour < 11 ? '早安' : hour < 13 ? '中午好' : hour < 18 ? '下午好' : hour < 23 ? '晚上好' : '夜深了';
    const displayName = preset.id === 'teacher' || preset.id === 'lawyer'
      ? baseName
      : preset.id === 'student' ? (/同学$/.test(name) ? name : name + '同学') : name;
    return String(preset.welcomeTemplate || '{greeting}，{name}')
      .replace('{name}', displayName)
      .replace('{greeting}', greeting)
      .replace('{slots}', String(slots))
      .replace('{pending}', String(pending));
  }

  /* ==========================================================================
     职业模块规格注册表：inputFields + generatePlan(inputs) → ModulePlan
     ========================================================================== */
  function occVal(inputs, key, dflt) {
    const v = inputs ? inputs[key] : '';
    return String(v === undefined || v === null || v === '' ? dflt : v).trim();
  }

  // —— 老师：备课助手（样板：先解析学段/学科/课题/时长，再按学段规则生成） ——
  function parseLessonGrade(raw) {
    const t = String(raw || '');
    if (/幼儿园|学前|宝宝|托班|幼儿/.test(t)) {
      const m = t.match(/小班|中班|大班/);
      return { band: 'kindergarten', classLabel: '幼儿园' + (m ? m[0] : '中班'), defaultMinutes: 15, maxMinutes: 25 };
    }
    if (/小学|低年级|高年级|[一二三四五六]年级/.test(t)) {
      if (/低年级|[一二]年级|1、2年级/.test(t)) {
        let label = (t.match(/[一二]年级|小学低年级|低年级/) || ['小学低年级'])[0];
        if (/小学/.test(t) && /^[一二]年级$/.test(label)) label = '小学' + label;
        return { band: 'lowerPrimary', classLabel: label, defaultMinutes: 25, maxMinutes: 35 };
      }
      let label = (t.match(/[三四五六]年级|小学高年级|高年级/) || ['小学高年级'])[0];
      if (/小学/.test(t) && /^[三四五六]年级$/.test(label)) label = '小学' + label;
      return { band: 'upperPrimary', classLabel: label, defaultMinutes: 40, maxMinutes: 60 };
    }
    if (/初中|初[一二三]|[七八九]年级/.test(t)) return { band: 'middle', classLabel: (t.match(/初[一二三]|[七八九]年级|初中/) || ['初中'])[0], defaultMinutes: 40, maxMinutes: 60 };
    if (/高中|高[一二三]/.test(t)) return { band: 'high', classLabel: (t.match(/高[一二三]|高中/) || ['高中'])[0], defaultMinutes: 45, maxMinutes: 90 };
    if (/大学|高校|成人|考研|本科|专科|职业/.test(t)) return { band: 'adult', classLabel: (t.match(/大学|高校|成人|考研|本科|专科/) || ['大学/成人'])[0], defaultMinutes: 45, maxMinutes: 90 };
    return null;
  }

  const LESSON_BANNED = /通用学科|通用年级|本节课课题|易混点与实际应用|初中\/通用年级/;

  // 从自然语言/表单混合解析出结构化备课输入；信息不足时给具体合理默认并记录说明
  function parseLessonInputs(goalText, baseInputs) {
    const text = String(goalText || '').trim();
    const base = baseInputs || {};
    const gGoal = parseLessonGrade(text);
    const gBase = parseLessonGrade(base.grade || '');
    const g = gGoal || gBase || { band: 'upperPrimary', classLabel: '小学高年级', defaultMinutes: 40, maxMinutes: 60 };
    const notes = [];
    const grade = (gGoal ? g.classLabel : (base.grade && !LESSON_BANNED.test(base.grade) ? base.grade : (g.classLabel || '小学高年级')));
    if (!gGoal && !gBase) notes.push(`未填写学段，已按${grade}默认`);

    // 学科
    let subject = base.subject && !LESSON_BANNED.test(base.subject) ? base.subject.trim() : '';
    if (!subject) {
      const sm = (text + ' ' + (base.topic || '')).match(/数学|语文|英语|物理|化学|生物|历史|地理|科学|美术|音乐|体育|编程|信息技术|道德与法治|语言/);
      if (sm) subject = sm[0];
      else if (/加法|减法|数字|数数|数量|形状|图形|计算|数|算式/.test(text + ' ' + (base.topic || ''))) subject = '数学';
      else if (/绘本|故事|拼音|识字|阅读|儿歌/.test(text + ' ' + (base.topic || ''))) subject = '语言';
      else if (/颜色|画画|手工|涂色/.test(text + ' ' + (base.topic || ''))) subject = '美术';
      else subject = g.band === 'kindergarten' ? '数学' : '综合实践';
    }

    // 课题：优先从自然语言中提取，其次使用表单里非占位的 topic
    let topic = '';
    const extractTopic = (src) => {
      let x = String(src || '');
      x = x.replace(/\d+\s*(分钟|min)/gi, ' ');
      x = x.replace(/幼儿园|学前|小班|中班|大班|小学低年级|小学高年级|低年级|高年级|小学|[一二三四五六]年级|初[一二三]|高[一二三]|初中|高中|大学|成人|职业|综合实践/g, ' ');
      x = x.replace(/讲练结合|小组探究|教学方式|游戏化实物|游戏化|案例讨论|讲练|讲授|复习课|让孩子们|让孩子|让小朋友|让同学们|帮助学生|了解|认识|学习|学会|掌握|理解|教会|怎么讲|怎么教|怎么上|如何讲|如何教|如何上|请|帮我|给|一堂课|一节课|备课|上课|教学|分钟/g, ' ');
      x = x.replace(/^[的了关于讲教\s，。,.、:：]+|[的了关于讲教\s，。,.、:：]+$/g, '').trim();
      return x.replace(/\s+/g, ' ').trim();
    };
    if (text) topic = extractTopic(text);
    if (topic && subject) {
      const subjTokens = [subject, '综合实践'].concat((subject.match(/数学|语文|英语|物理|化学|生物|历史|地理|科学|美术|音乐|体育|编程|信息技术|道德与法治|语言/g) || []));
      subjTokens.forEach(w => { if (w) topic = topic.replace(new RegExp(w, 'g'), ' '); });
      topic = topic.replace(/^[\s，。,.、:：的]+|[\s，。,.、:：的]+$/g, '').replace(/\s+/g, ' ').trim();
    }
    if (!topic && base.topic && !LESSON_BANNED.test(base.topic)) topic = String(base.topic).trim();
    if (!topic) {
      const defMap = { kindergarten: '数字简单加法', lowerPrimary: '20以内加减法', upperPrimary: '生活中的数学问题', middle: '勾股定理', high: '函数与图象', adult: '案例分析' };
      topic = defMap[g.band] || '生活中的数学问题';
      notes.push(`未填写课题，已按示例课题「${topic}」生成`);
    }

    // 时长：显式填写优先，但受学段硬约束；未填按时学段默认
    let explicit = null;
    const mm = (text + ' ' + (base.minutes || '')).match(/(\d{1,3})\s*(分钟|min)/i);
    if (mm) explicit = parseInt(mm[1], 10);
    else if (base.minutes && !Number.isNaN(parseInt(base.minutes, 10))) explicit = parseInt(base.minutes, 10);
    let minutes = explicit || g.defaultMinutes;
    if (explicit && explicit > g.maxMinutes) { minutes = g.maxMinutes; notes.push(`${g.classLabel}单节建议不超过 ${g.maxMinutes} 分钟，已调整为 ${minutes} 分钟`); }
    if (!explicit) notes.push(`未填写时长，已按${g.classLabel}默认 ${minutes} 分钟`);

    // 教学方法：幼儿园强制游戏化实物
    let method = base.method && !/通用/.test(base.method) ? base.method : '';
    if (g.band === 'kindergarten') method = '游戏化实物';
    else if (!method) method = (g.band === 'high' || g.band === 'adult') ? '案例讨论' : '讲练结合';

    const level = String(base.level || '').trim();
    return { grade, subject, topic, minutes: String(minutes), method, level, notes };
  }

  function distributeMinutes(total, n) {
    const base = Math.max(3, Math.floor(total / n));
    const arr = new Array(n).fill(base);
    let rem = total - base * n;
    for (let i = 0; rem > 0 && i < n; i++) { arr[i]++; rem--; }
    return arr;
  }

  function buildLessonPlan(inputs) {
    const norm = parseLessonInputs('', inputs);
    const grade = norm.grade, subject = norm.subject, topic = norm.topic;
    const minutes = Math.max(10, parseInt(norm.minutes, 10) || 40);
    const level = norm.level;
    const g = parseLessonGrade(grade) || { band: 'upperPrimary', classLabel: grade };
    const band = g.band;
    const notesLine = norm.notes && norm.notes.length ? norm.notes.join('；') : '';

    if (band === 'kindergarten') {
      const seg = distributeMinutes(minutes, 5);
      const gradeLabel = grade;
      const tasks = [
        { title: `故事导入（${seg[0]} 分钟）`, desc: `小兔有 2 根胡萝卜，妈妈又给 3 根，一共几根？请孩子用积木摆出来（围绕「${topic}」）`, amountOrDuration: `${seg[0]} 分钟`, tips: '用手偶/图片/积木讲故事，让孩子先动手摆', alternatives: ['用水果卡片讲故事'] },
        { title: `实物操作（${seg[1]} 分钟）`, desc: '每人拿 3 个积木，再加 2 个，数一数合起来是几个；引导说“3 和 2 合起来是 5”', amountOrDuration: `${seg[1]} 分钟`, tips: '手口一致点数，不要求写抽象算式', alternatives: ['用手指或水果卡片点数'] },
        { title: `游戏闯关（${seg[2]} 分钟）`, desc: '“买卖小超市”或“喂小动物”：抽数量卡片摆出相应数量并说出总数', amountOrDuration: `${seg[2]} 分钟`, tips: '孩子轮流当小老板/饲养员，人人参与', alternatives: ['“分水果”游戏：把两堆水果合起来数'] },
        { title: `手指谣 / 儿歌（${seg[3]} 分钟）`, desc: '边做手指动作边念加法儿歌，巩固“合起来”', amountOrDuration: `${seg[3]} 分钟`, tips: '注意力分散就切律动/换个游戏', alternatives: ['唱数数歌 + 拍手节奏'] },
        { title: `回顾与亲子任务（${seg[4]} 分钟）`, desc: '请孩子找家里 2 样东西合起来数一数；回家和家长玩分水果游戏', amountOrDuration: `${seg[4]} 分钟`, tips: '亲子小游戏，不布置书面题', alternatives: ['和爸爸妈妈玩“合起来是几”手指游戏'] },
      ];
      return {
        category: '备课助手',
        conclusion: `${gradeLabel}·${topic}（${minutes} 分钟游戏化）`,
        cardConclusion: `${gradeLabel}·${topic}（${minutes} 分钟游戏化）`,
        cardReason: `按「${gradeLabel} · ${subject} · ${topic} · ${minutes} 分钟」生成游戏化、实物化活动；不要求写抽象算式`,
        reasons: [
          `已识别为「${gradeLabel} · ${subject} · ${topic} · ${minutes} 分钟」`,
          `按学前特点：${minutes} 分钟拆成 5 个短环节（每环节 3~5 分钟），游戏化 + 实物操作 + 律动`,
          '教具：积木 / 水果卡片 / 手指 / 小篮子 / 数量卡片；关键提问：原来有几个？又来了几个？合起来一共几个？你怎么数的？',
          notesLine || '已按幼儿园中班 / 15 分钟默认规则生成',
        ],
        tasks, dailyTips: tasks.slice(0, 3).map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.tips })),
        safetyTips: [
          '单环节不超过 5 分钟，孩子注意力分散就切律动/换个游戏',
          '不抢跑抽象符号、不布置书面练习；教具小物件注意避免幼儿误吞',
          '用嗓保护：放慢语速、多喝温水，讲故事时可用手偶减轻连续说话负担',
        ],
        details: [
          { heading: '🎯 教学目标与教具', items: [`目标：在实物操作中理解“合起来”就是加法，能手口一致点数 5 以内/10 以内数量（${topic}）；不要求写抽象算式`, '教具：积木 / 水果卡片 / 手指 / 小篮子 / 数量卡片', `学段：${gradeLabel}，以游戏和动手操作为主`] },
          { heading: `⏱ 活动流程（共 ${minutes} 分钟）`, items: tasks.map(t => `${t.title}：${t.desc}`) },
          { heading: '❓ 关键提问', items: ['原来有几个？', '又来了几个？', '合起来一共几个？', '你怎么数的？'] },
          { heading: '🎲 游戏与亲子任务', items: ['游戏：买卖小超市 / 喂小动物 / 分水果', '亲子小游戏：找家里 2 样东西合起来数一数', '不布置书面题，回家和家长玩分水果游戏'] },
          { heading: '⚠️ 注意事项', items: ['不抢跑抽象符号、不做大量抽象算式训练，不布置书面练习', '单环节不超过 5 分钟，注意力分散就切律动', '用嗓保护与教具安全'] },
        ],
        alternatives: [
          { title: '积木版', desc: '全程用积木摆一摆、合起来数一数', tips: [
            { title: '积木故事导入', durationOrAmount: `${seg[0]} 分钟`, keyPoint: '小兔 2 根胡萝卜 + 妈妈给 3 根，用积木摆出来数一数' },
            { title: '积木合起来', durationOrAmount: `${seg[1]} 分钟`, keyPoint: '每人 3 块积木 + 2 块，说“3 和 2 合起来是 5”' },
            { title: '积木小超市', durationOrAmount: `${seg[2]} 分钟`, keyPoint: '抽数量卡摆积木当小老板，说出总数' },
            { title: '积木律动儿歌', durationOrAmount: `${seg[3]} 分钟`, keyPoint: '边拍手边念“合起来”儿歌' },
            { title: '收积木亲子任务', durationOrAmount: `${seg[4]} 分钟`, keyPoint: '回家和家长用积木/水果玩“合起来是几”' },
          ] },
          { title: '故事版', desc: '用小动物故事串起 5 个环节', tips: [
            { title: '小兔分胡萝卜故事', durationOrAmount: `${seg[0]} 分钟`, keyPoint: '小兔有 2 根胡萝卜，妈妈又给 3 根，孩子用积木摆故事' },
            { title: '帮小兔合起来', durationOrAmount: `${seg[1]} 分钟`, keyPoint: '先摆 3 根再添 2 根，边摆边说“合起来是 5”' },
            { title: '动物餐厅游戏', durationOrAmount: `${seg[2]} 分钟`, keyPoint: '给小动物上菜：两份食物合起来一共几份' },
            { title: '故事儿歌律动', durationOrAmount: `${seg[3]} 分钟`, keyPoint: '跟着节奏拍手念故事儿歌' },
            { title: '回家讲故事', durationOrAmount: `${seg[4]} 分钟`, keyPoint: '把今天的小兔故事讲给家长听，和家长分水果' },
          ] },
          { title: '手指谣版', desc: '用手指和儿歌理解“合起来”', tips: [
            { title: '手指故事导入', durationOrAmount: `${seg[0]} 分钟`, keyPoint: '伸出 2 根手指，再伸出 3 根，一共几根？' },
            { title: '手指合起来', durationOrAmount: `${seg[1]} 分钟`, keyPoint: '一只手 3 根 + 另一只手 2 根，合起来数一数 5 根' },
            { title: '手指游戏闯关', durationOrAmount: `${seg[2]} 分钟`, keyPoint: '听口令伸手指，合起来说出总数' },
            { title: '手指谣跟唱', durationOrAmount: `${seg[3]} 分钟`, keyPoint: '边做动作边念数字手指谣' },
            { title: '亲子手指游戏', durationOrAmount: `${seg[4]} 分钟`, keyPoint: '回家和家长玩“合起来是几”手指游戏' },
          ] },
        ],
        metrics: { items: [{ label: '学段', value: gradeLabel }, { label: '总时长', value: `${minutes} 分钟` }, { label: '环节', value: '5 个短环节' }], dailyTarget: 5, unit: '个环节', track: 'tasks' },
        recordFields: { placeholder: `如：完成${gradeLabel}《${topic}》${minutes} 分钟游戏活动，孩子们…` },
        userGoal: `${gradeLabel} ${subject} ${topic}`,
      };
    }

    if (band === 'lowerPrimary') {
      const seg = distributeMinutes(minutes, 4);
      const tasks = [
        { title: `情境导入（${seg[0]} 分钟）`, desc: `用具体情境/图片引出《${topic}》：例如分糖果、排队、分水果，请学生说一说发现了什么`, amountOrDuration: `${seg[0]} 分钟`, tips: '贴近生活的具体情境，鼓励学生口头表达', alternatives: ['用小故事导入'] },
        { title: `动手操作（${seg[1]} 分钟）`, desc: `用小棒/卡片/实物摆一摆《${topic}》，边摆边说自己的做法`, amountOrDuration: `${seg[1]} 分钟`, tips: '少书面，多动手和口头表达', alternatives: ['同桌互相摆一摆、说一说'] },
        { title: `口头表达 / 小游戏（${seg[2]} 分钟）`, desc: '同桌互说思路或小游戏抢答，用口头方式检验理解', amountOrDuration: `${seg[2]} 分钟`, tips: '让学生说“我是怎么想的”', alternatives: ['小组比赛说算式/说思路'] },
        { title: `小结与亲子任务（${seg[3]} 分钟）`, desc: '用 1 个问题回顾要点，布置口头/亲子小任务（找生活中的例子）', amountOrDuration: `${seg[3]} 分钟`, tips: '作业以口头和生活实践为主，少书面', alternatives: ['回家和爸爸妈妈说一说今天学到的'] },
      ];
      return {
        category: '备课助手',
        conclusion: `${grade}·${subject}《${topic}》（${minutes} 分钟 · 情境动手 + 口头表达）`,
        cardConclusion: `${grade}·${subject}《${topic}》（${minutes} 分钟 · 情境动手 + 口头表达）`,
        cardReason: `按「${grade} · ${subject} · ${topic} · ${minutes} 分钟」生成低年级方案：具体情境 + 动手 + 口头表达，少书面`,
        reasons: [`已识别为「${grade} · ${subject} · 《${topic}》 · ${minutes} 分钟」`, '小学低年级：具体情境 + 动手操作 + 口头表达，少书面练习', notesLine || '已按小学低年级默认 25 分钟生成'],
        tasks, dailyTips: tasks.slice(0, 3).map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.tips })),
        safetyTips: ['少布置书面练习，以动手和口头表达为主', '用嗓保护：放慢语速、多喝温水；小教具注意安全', '关注每个孩子是否参与，及时鼓励'],
        details: [
          { heading: `🎯 教学目标（${topic}）`, items: [`理解《${topic}》的基本含义，能用实物或图画表示`, `能用自己的话说一说思考过程`, `在动手操作中体验数学/学科乐趣`] },
          { heading: `⏱ 课堂流程（共 ${minutes} 分钟）`, items: tasks.map(t => `${t.title}：${t.desc}`) },
          { heading: '❓ 关键提问与例子', items: [`生活中哪里见过和《${topic}》有关的事？`, '你是怎么想的？能说给大家听吗？', '还有别的方法吗？'] },
          { heading: '⚠️ 注意事项', items: ['少书面练习，以具体情境和动手操作为主', '提问后给学生思考时间，多鼓励口头表达', '作业以亲子小任务/口头练习为主'] },
        ],
        alternatives: [
          { title: '故事版', desc: '用一个完整小故事串起 4 个环节。', tips: [{ title: '故事串环节', durationOrAmount: `${minutes} 分钟`, keyPoint: '故事角色带动学生动手操作' }] },
          { title: '卡片游戏版', desc: '用数字/图片卡片玩配对、接龙小游戏。', tips: [{ title: '卡片接龙', durationOrAmount: `${minutes} 分钟`, keyPoint: '抽卡片摆一摆、说一说' }] },
        ],
        metrics: { items: [{ label: '学段', value: grade }, { label: '总时长', value: `${minutes} 分钟` }, { label: '环节', value: '4 个环节' }], dailyTarget: 4, unit: '个环节', track: 'tasks' },
        recordFields: { placeholder: `如：完成${grade}《${topic}》${minutes} 分钟教学，学生…` },
        userGoal: `${grade} ${subject} ${topic}`,
      };
    }

    if (band === 'high' || band === 'adult') {
      const seg = distributeMinutes(minutes, 5);
      const tasks = [
        { title: `案例/问题导入（${seg[0]} 分钟）`, desc: `用一个真实案例或问题情境引入《${topic}》，提出本节要解决的核心问题`, amountOrDuration: `${seg[0]} 分钟`, tips: '案例贴近学科或行业实际', alternatives: ['用一段短视频/新闻案例导入'] },
        { title: `核心讲解与讨论（${seg[1]} 分钟）`, desc: `讲解《${topic}》的核心框架，结合${subject}方法组织提问或讨论`, amountOrDuration: `${seg[1]} 分钟`, tips: '少灌输，多让学生分析', alternatives: ['先小组讨论再总结'] },
        { title: `案例研讨 / 小组任务（${seg[2]} 分钟）`, desc: `围绕《${topic}》给出研讨问题或小组任务，学生分组讨论并汇报`, amountOrDuration: `${seg[2]} 分钟`, tips: '每组输出 1 个观点/方案', alternatives: ['改为个人思考 + 全班分享'] },
        { title: `练习 / 项目实践（${seg[3]} 分钟）`, desc: '完成一道综合任务或项目小练习，检验对核心方法的掌握', amountOrDuration: `${seg[3]} 分钟`, tips: '任务尽量接近真实应用', alternatives: ['布置课堂小测 + 讨论订正'] },
        { title: `总结与拓展（${seg[4]} 分钟）`, desc: '回顾核心结论，布置拓展任务/阅读或项目作业', amountOrDuration: `${seg[4]} 分钟`, tips: '拓展任务分层：必做 + 选做', alternatives: ['让学生用一句话总结'] },
      ];
      return {
        category: '备课助手',
        conclusion: `${grade}·${subject}《${topic}》（${minutes} 分钟 · 案例讨论/项目实践）`,
        cardConclusion: `${grade}·${subject}《${topic}》（${minutes} 分钟 · 案例讨论/项目实践）`,
        cardReason: `按「${grade} · ${subject} · ${topic} · ${minutes} 分钟」生成以案例、研讨、项目实践为主的方案`,
        reasons: [`已识别为「${grade} · ${subject} · 《${topic}》 · ${minutes} 分钟」`, '高中/大学成人：案例 + 讨论 + 项目实践为主，减少单向灌输', notesLine || '已按高中/大学默认 45 分钟生成'],
        tasks, dailyTips: tasks.slice(0, 3).map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.tips })),
        safetyTips: ['用嗓保护：讲课时放慢语速、多喝温水；避免连续单向讲授', '案例讨论注意尊重不同观点，涉及个人信息注意脱敏', '作业量遵循学校规定'],
        details: [
          { heading: `🎯 教学目标（${topic}）`, items: [`理解并应用《${topic}》的核心框架与方法`, `能通过案例或项目分析具体问题`, `培养批判性思维与团队协作`] },
          { heading: `⏱ 课堂流程（共 ${minutes} 分钟）`, items: tasks.map(t => `${t.title}：${t.desc}`) },
          { heading: '❓ 关键提问与讨论题', items: [`案例中最关键的问题是什么？`, `如何用《${topic}》的方法分析？`, '还有哪些替代方案？各自的利弊？'] },
          { heading: '📝 练习与拓展', items: ['课堂综合任务 1 个（个人/小组）', '必做：巩固核心方法的任务', '选做/拓展：阅读、案例或项目任务'] },
          { heading: '⚠️ 注意事项', items: ['减少单向灌输，每 10~15 分钟安排一次讨论/提问', '讨论后及时总结，明确关键结论', '案例材料注意版权与脱敏'] },
        ],
        alternatives: [
          { title: '案例研讨版', desc: '以一个案例贯穿整节课，学生分组讨论汇报。', tips: [{ title: '案例研讨会', durationOrAmount: `${minutes} 分钟`, keyPoint: '分组讨论 + 汇报 + 点评' }] },
          { title: '项目实践版', desc: '以小组完成一个小项目/任务为主线。', tips: [{ title: '项目任务', durationOrAmount: `${minutes} 分钟`, keyPoint: '明确产出物与汇报时间' }] },
        ],
        metrics: { items: [{ label: '学段', value: grade }, { label: '总时长', value: `${minutes} 分钟` }, { label: '环节', value: '5 个环节' }], dailyTarget: 5, unit: '个环节', track: 'tasks' },
        recordFields: { placeholder: `如：完成${grade}《${topic}》${minutes} 分钟案例讨论课，学生…` },
        userGoal: `${grade} ${subject} ${topic}`,
      };
    }

    // 小学高年级 / 初中：保留熟悉的「导入-新授-互动-练习-小结」流程
    const seg = distributeMinutes(minutes, 5);
    const tIntro = seg[0], tNew = seg[1], tInteract = seg[2], tPractice = seg[3], tSummary = seg[4];
    const method = norm.method || '讲练结合';
    const isReview = /复习/.test(method);
    const isInquiry = /探究|小组/.test(method);
    const gradeLabel = grade;
    const tasks = [
      { title: `导入（${tIntro} 分钟）`, desc: `用生活情境或旧知引出《${topic}》：抛出 1 个问题让学生猜一猜/举例子`, amountOrDuration: `${tIntro} 分钟`, tips: '情境贴近学生生活，快速聚焦本课核心问题', alternatives: ['用旧知复习 2 分钟直接导入'] },
      { title: `新授（${tNew} 分钟）`, desc: `讲清《${topic}》的核心概念/方法，板书或 PPT 呈现关键步骤与易错点`, amountOrDuration: `${tNew} 分钟`, tips: `围绕重难点展开；${isInquiry ? '留 3 分钟让学生先尝试' : '每讲一个要点停下来确认理解'}`, alternatives: ['先让学生带着 2 个问题翻看书本 3~5 分钟再讲'] },
      { title: `互动（${tInteract} 分钟）`, desc: '抛出 2~3 个关键提问或例题，同桌讨论/上台演示', amountOrDuration: `${tInteract} 分钟`, tips: '先提问后点名，给学生 30 秒思考时间', alternatives: ['小组抢答或举手回答'] },
      { title: `练习（${tPractice} 分钟）`, desc: `围绕《${topic}》课堂练习：基础题 2 道 + 提升题 1 道，当堂巡视反馈`, amountOrDuration: `${tPractice} 分钟`, tips: '先独立完成，再同桌互查', alternatives: ['只做基础题 2 道，提升题留课后'] },
      { title: `小结与分层作业（${tSummary} 分钟）`, desc: '用 1 个问题带学生回顾要点，布置必做+选做分层作业', amountOrDuration: `${tSummary} 分钟`, tips: '作业分必做/选做两层，量符合学校规定', alternatives: ['让学生用一句话总结收获'] },
    ];
    return {
      category: '备课助手',
      conclusion: `${gradeLabel}${subject}《${topic}》${minutes} 分钟 · ${method}：导入 ${tIntro}′ → 新授 ${tNew}′ → 互动 ${tInteract}′ → 练习 ${tPractice}′ → 小结 ${tSummary}′`,
      cardConclusion: `${gradeLabel}${subject}《${topic}》${minutes} 分钟 · ${method}：导入 ${tIntro}′ → 新授 ${tNew}′ → 互动 ${tInteract}′ → 练习 ${tPractice}′ → 小结 ${tSummary}′`,
      cardReason: `按你填写的「${gradeLabel} · ${subject} · ${topic} · ${minutes} 分钟 · ${method}」生成可执行的课堂流程、提问、练习与分层作业`,
      reasons: [
        `你提供了「${gradeLabel} · ${subject} · 《${topic}》 · ${minutes} 分钟 · ${method}」，已按此生成课堂流程`,
        level ? `已结合学情/分层需求：${level}` : '学情未填写：按中等水平设计，作业分必做/选做两层可自行调整',
        notesLine || (isReview ? '复习课侧重：以练带讲，快速回顾后聚焦易错点' : isInquiry ? '小组探究侧重：先给任务与问题，再组织讨论汇报' : '讲练结合：先讲清核心，再用关键提问和当堂练习检验理解'),
      ],
      tasks, dailyTips: tasks.slice(0, 3).map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.tips })),
      safetyTips: ['用嗓保护：讲课时放慢语速、多喝温水，需要时用扩音器，避免连续大声讲课', '课堂公平与安全：提问照顾不同水平学生，实验/教具按规范使用', '作业量遵循学校规定，关注学生负担与休息'],
      details: [
        { heading: `🎯 教学目标与重难点（${topic}）`, items: [`知识与技能：理解并掌握《${topic}》的核心概念/方法（${subject} · ${gradeLabel}）`, `过程与方法：通过提问、例题和练习，体验${method}的学习过程`, `重点：${topic}的核心内容；难点：本课易错点与实际问题应用${level ? '（分层关注：' + level + '）' : ''}`] },
        { heading: `⏱ 课堂流程时间分配（共 ${minutes} 分钟）`, items: [`导入 ${tIntro}′ → 新授 ${tNew}′ → 互动 ${tInteract}′ → 练习 ${tPractice}′ → 小结 ${tSummary}′`, '环节之间用 1 个问题或指令过渡', '时间紧时优先保证新授与练习'] },
        { heading: `❓ 关键提问与例子（针对《${topic}》）`, items: [`导入提问：生活中哪些现象和《${topic}》有关？`, '核心提问：为什么要这样做？还有别的方法吗？', '例题：1 个基础例子 + 1 个变式，让学生先说思路再动笔'] },
        { heading: '🖊 板书 / PPT 要点', items: ['标题：课题 + 核心问题', '主板书：3~4 条关键结论/步骤，用箭头标关系', 'PPT：每个环节 1~2 页，少字多图，关键处留白'] },
        { heading: '📝 课堂练习与分层作业', items: [`课堂练习（${topic}）：基础 2 题 + 提升 1 题，当堂反馈`, '必做作业：巩固核心方法 3~5 题', '选做/挑战作业：开放题或生活应用 1 题', level ? '分层建议：' + level : '按基础/提升两层布置'] },
        { heading: '⚠️ 常见误区 / 避坑', items: [`学生只记结论不理解《${topic}》的适用条件`, '一讲到底：每 10~15 分钟让学生动笔或回答一次', '提问后要留思考时间，别自问自答；板书别写太满'] },
      ],
      alternatives: [
        { title: '先尝试后讲解', desc: '新授前让学生带着 2 个问题尝试 3~5 分钟，再针对问题讲解。', tips: [{ title: '先试后讲', durationOrAmount: '3~5 分钟', keyPoint: '带着 2 个问题尝试，不要求全对' }] },
        { title: isReview ? '讲评简化版' : '复习课简化版', desc: '略去导入，以练带讲，聚焦易错点。', tips: [{ title: '以练带讲', durationOrAmount: `${minutes} 分钟`, keyPoint: '先做题再讲评，聚焦易错点' }] },
      ],
      metrics: { items: [{ label: '学段', value: gradeLabel }, { label: '课时时长', value: `${minutes} 分钟` }, { label: '课堂环节', value: '5 个环节' }, { label: '作业', value: '必做 + 选做' }], dailyTarget: 5, unit: '个环节', track: 'tasks' },
      recordFields: { placeholder: `如：完成${gradeLabel}《${topic}》备课（${minutes} 分钟/${method}），课堂效果…` },
      userGoal: `${gradeLabel} ${subject} ${topic} ${method}`,
    };
  }

  // —— 老师：课堂与班级管理 ——
  function buildClassroomPlan(inputs) {
    const stage = occVal(inputs, 'stage', '初中');
    const scene = occVal(inputs, 'scene', '学生走神');
    const note = occVal(inputs, 'note', '');
    const scriptMap = {
      '学生走神': '「我注意到你刚才有一会儿没跟上，是哪里没听懂，还是昨晚没休息好？」',
      '课堂纪律': '「刚才教室里有点吵，我猜是大家对这个话题有想法。我们约定：想发言先举手，给两分钟说完。」',
      '家校沟通': '「您好，想和您同步一下孩子最近在校的学习情况，也想听听他在家的状态，我们一起想办法。」',
      '作业拖欠': '「这次的作业你遇到了什么困难？我们一起看看先怎么补上。」',
    };
    const script = scriptMap[scene] || scriptMap['学生走神'];
    return {
      category: '班级管理',
      conclusion: `${stage}「${scene}」：先私下了解原因 → 用具体话术沟通 → 约定一个可执行的小改进 → 一周后跟进`,
      cardConclusion: `${stage}「${scene}」：先私下了解原因 → 用具体话术沟通 → 约定一个可执行的小改进 → 一周后跟进`,
      cardReason: `按「${stage} · ${scene}」场景给出沟通步骤、话术与注意事项${note ? '（已考虑：' + note + '）' : ''}`,
      reasons: [`你选择了「${stage}」学段和「${scene}」场景，已生成对应沟通步骤`, '先倾听再沟通，避免当众激化；用小约定代替大道理', note ? `已结合补充说明：${note}` : '可补充具体学生情况生成更贴合的沟通要点'],
      tasks: [
        { title: '私下了解情况', desc: `找${scene === '家校沟通' ? '家长和孩子' : '学生'}单独聊 3~5 分钟，先听他说最近的状态与困难`, amountOrDuration: '5~10 分钟', tips: '选安静、不被打扰的时间和地点', alternatives: ['课间走廊轻声问几句'] },
        { title: '用具体话术沟通', desc: `参考话术：${script}`, amountOrDuration: '5 分钟', tips: '只谈具体行为，不贴标签、不当众批评', alternatives: ['先写几条沟通要点再谈'] },
        { title: '约定一个小改进', desc: '和学生/家长一起定 1 件能做到的小事 + 时间点（如“这周每天按时交作业”）', amountOrDuration: '5 分钟', tips: '目标越小越容易做到，可写下来', alternatives: ['先约定明天观察一天'] },
        { title: '记录并一周后跟进', desc: '记录沟通要点和约定，一周后回看是否有改进', amountOrDuration: '2 分钟', tips: '记录事实和约定，不在公开群里讨论学生隐私', alternatives: ['在办公本/便签记一句提醒'] },
      ],
      dailyTips: [
        { title: '先听后说', durationOrAmount: '5~10 分钟', keyPoint: '私下了解原因' },
        { title: '具体话术沟通', durationOrAmount: '5 分钟', keyPoint: '谈行为不贴标签' },
        { title: '约定 + 跟进', durationOrAmount: '一周后', keyPoint: '小约定，记录回看' },
      ],
      safetyTips: [
        '保护学生隐私与自尊：不当众羞辱、不体罚，不在公开群讨论个人隐私',
        '涉及欺凌、自伤、心理危机或人身安全，立即上报学校并按流程联系家长/专业人员',
        '家校沟通保持客观记录，避免情绪化表述；必要时请年级组/心理老师共同参与',
      ],
      details: [
        { heading: '沟通步骤', items: ['观察并记录具体行为（时间、场景、表现）', '私下倾听：先问原因和感受', '说明底线与期望，讨论可行办法', '约定 1 个小目标与跟进时间'] },
        { heading: '应对话术参考', items: [script, '少用“你总是/你从来不”，多用“我注意到…”“我们能不能…”', '给学生 10 秒思考后再回应'] },
        { heading: '注意事项', items: ['不在全班面前点名批评', '和家长沟通先说孩子优点与具体表现', '需要时请班主任、心理老师、年级组一起支持'] },
      ],
      alternatives: [
        { title: '课间 2 分钟轻声提醒', desc: '问题还很轻微时，课间用轻松语气提醒即可。', tips: [{ title: '课间提醒', durationOrAmount: '2 分钟', keyPoint: '只谈具体行为' }] },
        { title: '请同伴/班干部协助', desc: '让班干部或同桌帮忙提醒，教师后续再跟进。', tips: [{ title: '同伴支持', durationOrAmount: '课堂中', keyPoint: '避免变成“打小报告”' }] },
      ],
      metrics: { items: [{ label: '沟通步骤', value: '4 项' }, { label: '学段/场景', value: `${stage} · ${scene}` }, { label: '跟进', value: '一周后回看' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：与${scene}学生私下沟通，约定…，一周后回看` },
      userGoal: `${stage} ${scene}`,
    };
  }

  // —— 学生：论文 / 文献查找 ——
  function buildPaperSearchPlan(inputs) {
    const major = occVal(inputs, 'major', '');
    const topic = occVal(inputs, 'topic', '研究主题');
    const deadline = occVal(inputs, 'deadline', '本周');
    const lengthType = occVal(inputs, 'lengthType', '课程论文');
    const needs = occVal(inputs, 'needs', '');
    const kw = topic.replace(/\s+/g, ' ');
    const query = `("${kw}") AND (综述 OR review)`;
    return {
      category: '学习检索',
      conclusion: `${major ? major + ' · ' : ''}${topic}（${lengthType}，${deadline}）：先用检索式找准文献，再读摘要做笔记、搭好提纲`,
      cardConclusion: `${major ? major + ' · ' : ''}${topic}（${lengthType}，${deadline}）：先用检索式找准文献，再读摘要做笔记、搭好提纲`,
      cardReason: `按你输入的「${topic} · ${lengthType} · ${deadline}」生成检索式、官方入口、阅读与提纲要领${needs ? '（侧重：' + needs + '）' : ''}`,
      reasons: [
        `你填写了主题「${topic}」、类型「${lengthType}」、截止「${deadline}」，已生成对应检索与阅读计划`,
        `检索式示例：${query}；可在知网/Google Scholar/arXiv 等官方入口使用`,
        needs ? `按你的需求「${needs}」优先筛选相关文献` : '先看综述与高被引文献，快速建立框架',
        '本地不编造论文题目/作者/DOI，所有文献以数据库检索原文为准',
      ],
      tasks: [
        { title: '确定检索式与关键词', desc: `核心关键词：「${kw}」；可加英文词或限定词；检索式示例：${query}`, amountOrDuration: '5 分钟', tips: '同义词/英文词一起试，扩大召回', alternatives: ['先用 1 个核心关键词检索'] },
        { title: '打开官方入口检索筛选', desc: `用知网 / Google Scholar / arXiv 检索「${kw}」，按相关性/时间筛选 5~8 篇，再挑 2~3 篇精读`, amountOrDuration: '15 分钟', tips: '优先近 3 年、综述或高被引；核对年份与来源', alternatives: ['只看中文综述，降低阅读量'] },
        { title: '读摘要做阅读笔记', desc: '对 1~2 篇最相关的记录：研究问题、方法、结论、我的疑问', amountOrDuration: '15 分钟', tips: '写到下方记录或文献笔记模块', alternatives: ['只读摘要和结论部分'] },
        { title: `搭建「${lengthType}」提纲`, desc: `结合 ${lengthType} 要求列出提纲：引言/研究问题 → 文献梳理 → 分析/方法 → 结论与建议`, amountOrDuration: '10 分钟', tips: `截止 ${deadline}，先列一级标题再填内容`, alternatives: ['先复制学院/期刊的论文模板再填'] },
        { title: '保存关键词与待读列表', desc: '点击上方保存关键词，记录待读文献和注意事项', amountOrDuration: '2 分钟', tips: '下次直接接着找', alternatives: ['截图收藏页面并标注日期'] },
      ],
      dailyTips: [
        { title: '确定检索式', durationOrAmount: '5 分钟', keyPoint: `关键词「${kw}」+ 英文词` },
        { title: '官方入口筛选文献', durationOrAmount: '15 分钟', keyPoint: '核对原文，不编造文献' },
        { title: '读摘要 + 提纲', durationOrAmount: '25 分钟', keyPoint: '问题/方法/结论/提纲' },
      ],
      safetyTips: [
        '本地不展示或编造实时论文、作者、DOI，请打开官方数据库检索并核对原文',
        '引用数据与结论前阅读原文，注意年份、来源、撤稿与预印本状态',
        '论文查重与引用格式以学校/期刊要求为准',
      ],
      details: [
        { heading: '检索式与入口', items: [`检索式示例：${query}；中文可试：${kw} 研究`, '知网 CNKI：中文期刊/学位论文（复制关键词到站内检索）', 'Google Scholar：中英文综合学术搜索', 'arXiv：预印本/最新进展（需甄别未同行评审）'] },
        { heading: '阅读与笔记计划', items: [`今日精读 1~2 篇（主题：${kw}）`, '笔记字段：研究问题 / 方法 / 结论 / 我的疑问', '记录来源与阅读日期，方便引用核对'] },
        { heading: `${lengthType}提纲模板`, items: ['1. 引言与问题提出', '2. 文献综述/理论基础', '3. 研究方法或分析框架', '4. 论证/结果与分析', '5. 结论与建议', `6. 参考文献（按学校/期刊格式）｜截止：${deadline}`] },
      ],
      alternatives: [
        { title: '只读一篇综述', desc: '时间紧就找一篇近期综述快速建立框架。', tips: [{ title: '搜综述', durationOrAmount: '10 分钟', keyPoint: '关键词 + 综述/Review' }] },
        { title: '先列提纲再查文献', desc: '先搭提纲，再按各部分针对性找文献。', tips: [{ title: '按提纲检索', durationOrAmount: '15 分钟', keyPoint: '每部分找 1~2 篇即可' }] },
      ],
      metrics: { items: [{ label: '截止时间', value: deadline }, { label: '文献类型', value: lengthType }, { label: '今日阅读', value: '1~2 篇摘要' }, { label: '核心关键词', value: kw }], dailyTarget: 5, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：主题「${kw}」，检索 8 篇，精读 1 篇，笔记…提纲…` },
      userGoal: `${major} ${topic} ${lengthType} ${deadline}`,
    };
  }

  // —— 学生：备考 / 复习计划 ——
  function buildExamPlanOcc(inputs) {
    const subject = occVal(inputs, 'subject', '本阶段考试科目');
    const dateRaw = occVal(inputs, 'examDate', '30天后');
    let daysLeft = parseInt(dateRaw, 10);
    const dm = String(dateRaw).match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (dm) {
      const target = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]));
      daysLeft = Math.ceil((target - new Date()) / 86400000);
    }
    if (!daysLeft || Number.isNaN(daysLeft) || daysLeft < 1) daysLeft = 30;
    const daily = Math.max(15, Math.min(600, parseInt(occVal(inputs, 'dailyMinutes', '60'), 10) || 60));
    const p1 = Math.max(1, Math.round(daysLeft * 0.4));
    const p2 = Math.max(1, Math.round(daysLeft * 0.35));
    const p3 = Math.max(1, daysLeft - p1 - p2);
    const review = Math.max(10, Math.round(daily * 0.3));
    const learn = Math.max(10, Math.round(daily * 0.4));
    const practice = Math.max(10, daily - review - learn);
    return {
      category: '备考计划',
      conclusion: `${subject}备考还剩约 ${daysLeft} 天：按「基础→强化→冲刺」推进，今天学 ${daily} 分钟`,
      cardConclusion: `${subject}备考还剩约 ${daysLeft} 天：按「基础→强化→冲刺」推进，今天学 ${daily} 分钟`,
      cardReason: `按你填写的「${subject} · ${dateRaw} · 每天 ${daily} 分钟」生成阶段计划与今日任务`,
      reasons: [`你填写了科目「${subject}」、考试时间「${dateRaw}」（约 ${daysLeft} 天）、每天 ${daily} 分钟`, `阶段拆分：基础 ${p1} 天 → 强化 ${p2} 天 → 冲刺 ${p3} 天`, '每天固定时长+错题复习，比临时抱佛脚更稳'],
      tasks: [
        { title: '复习旧内容与错题', desc: `回顾昨天的错题/笔记（${subject}）`, amountOrDuration: `${review} 分钟`, tips: '只看错题和不会的知识点', alternatives: ['只看错题本'] },
        { title: '学习新内容/专项', desc: `${subject} 当前阶段重点内容，一次一个知识点`, amountOrDuration: `${learn} 分钟`, tips: `当前阶段：${daysLeft > p1 + p2 ? '基础阶段' : daysLeft > p3 ? '强化阶段' : '冲刺阶段'}`, alternatives: ['只听一小节网课/看书一节'] },
        { title: '做题与订正', desc: '完成练习并订正，把错题记下来', amountOrDuration: `${practice} 分钟`, tips: '错题标注「概念/粗心/不会」', alternatives: ['只做基础题并订正'] },
        { title: '今日复盘与标记', desc: '写下今天完成情况与明天的第一件事', amountOrDuration: '3 分钟', tips: '记录到下方', alternatives: ['睡前口头回顾一遍'] },
      ],
      dailyTips: [
        { title: '复习旧内容', durationOrAmount: `${review} 分钟`, keyPoint: '错题与笔记' },
        { title: '学新内容', durationOrAmount: `${learn} 分钟`, keyPoint: '一次一个知识点' },
        { title: '做题订正', durationOrAmount: `${practice} 分钟`, keyPoint: '记录错题原因' },
      ],
      safetyTips: ['别熬夜硬撑，保证睡眠与饮食；身体不适先休息', '以官方考试大纲和报名信息为准', '压力大时适当运动或倾诉，不必和别人比进度'],
      details: [
        { heading: '阶段计划', items: [`基础阶段（前 ${p1} 天）：过一遍大纲/教材，建立知识框架`, `强化阶段（${p2} 天）：按章节专项刷题，整理错题本`, `冲刺阶段（${p3} 天）：真题限时模拟，查漏补缺`, '最后 3 天：只回顾错题与高频考点'] },
        { heading: '每日任务模板', items: [`复习 ${review} 分钟 → 学习 ${learn} 分钟 → 做题订正 ${practice} 分钟`, '睡前 3 分钟回顾今天学了什么'] },
        { heading: '错题复习', items: ['记录题干关键信息与错因', '隔 1 天、3 天、7 天重做', '周末只看错题本'] },
      ],
      alternatives: [
        { title: '时间不够的急救版', desc: '只抓高频考点和真题。', tips: [{ title: '真题优先', durationOrAmount: '每天 1 套', keyPoint: '只做高频题型+错题' }] },
        { title: '碎片时间版', desc: '通勤/排队时背知识点或错题。', tips: [{ title: '碎片复习', durationOrAmount: '每次 5~10 分钟', keyPoint: '只看错题和公式' }] },
      ],
      metrics: { items: [{ label: '剩余天数', value: `${daysLeft} 天` }, { label: '每天时长', value: `${daily} 分钟` }, { label: '阶段', value: '基础/强化/冲刺' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：${subject}学 ${daily} 分钟，完成___，错题___道` },
      userGoal: `${subject} ${dateRaw} ${daily}分钟`,
    };
  }

  // —— 律师：案件梳理 / 时间线 ——
  function buildCaseTimelinePlan(inputs) {
    const caseType = occVal(inputs, 'caseType', '民间借贷纠纷');
    const stage = occVal(inputs, 'stage', '庭前准备');
    const dispute = occVal(inputs, 'dispute', '借款是否实际交付');
    const evidence = occVal(inputs, 'evidence', '转账记录 / 借条原件');
    return {
      category: '案件管理',
      conclusion: `${caseType}（${stage}）：先搭时间线、明确「${dispute}」争议焦点、列出证据与待核实项，再定下一步`,
      cardConclusion: `${caseType}（${stage}）：先搭时间线、明确「${dispute}」争议焦点、列出证据与待核实项，再定下一步`,
      cardReason: `按你输入的「${caseType} · ${stage} · 争议：${dispute}」生成时间线框架、证据清单与下一步动作`,
      reasons: [
        `你填写了案由「${caseType}」、阶段「${stage}」、核心争议「${dispute}」`,
        '先梳理事实时间线与证据对应关系，是庭前准备和风险排查的基础',
        '本工具不提供正式法律意见，所有事实、证据与期限以案卷和官方材料为准',
      ],
      tasks: [
        { title: '搭建案件时间线框架', desc: `按日期列出「${caseType}」关键事实、沟通记录、提交节点，标出与「${dispute}」相关的事件`, amountOrDuration: '20 分钟', tips: '每行写：日期｜事件｜来源材料｜对应争议点', alternatives: ['先只整理最近 30 天的关键事件'] },
        { title: '明确争议焦点', desc: `围绕「${dispute}」列出 1~3 个争议焦点及双方可能主张`, amountOrDuration: '10 分钟', tips: '每个焦点对应事实与证据', alternatives: ['先列 1 个最核心的争议'] },
        { title: '整理证据清单与待核实项', desc: `针对「${evidence}」核对证据名称、原件/复印件、证明目的、是否齐全`, amountOrDuration: '15 分钟', tips: '以案卷原件为准；缺项标注待补充', alternatives: ['只先核对与最近期限相关的证据'] },
        { title: '列出下一步动作', desc: '根据阶段（' + stage + '）列出待办：期限核对、补充证据、与当事人/法院确认事项', amountOrDuration: '10 分钟', tips: '不确定的事项向主办律师确认', alternatives: ['在案卷/日历中标注最近截止日'] },
      ],
      dailyTips: [
        { title: '搭时间线', durationOrAmount: '20 分钟', keyPoint: `按日期梳理「${caseType}」` },
        { title: '明确争议焦点', durationOrAmount: '10 分钟', keyPoint: `围绕「${dispute}」` },
        { title: '证据清单 + 下一步', durationOrAmount: '15 分钟', keyPoint: '以案卷为准，标注待核实' },
      ],
      safetyTips: [
        '本工具仅用于个人事务梳理，不构成正式法律意见，不替代执业律师对具体案件的专业判断',
        '所有法条、期限、程序与证据要求请以案卷材料、法院通知和官方数据库为准，不伪造法条或判例',
        '注意保密：不在非安全环境上传或分享当事人隐私、案卷原件',
      ],
      details: [
        { heading: '🗓 时间线框架', items: ['日期｜事件｜来源材料｜对应争议点｜下一步', `围绕「${dispute}」标注关键事件节点`, '区分已确认事实与待核实信息'] },
        { heading: '⚖️ 争议焦点（待与主办律师确认）', items: [`焦点 1：${dispute}`, '焦点 2：相关事实由谁举证、证明标准', '焦点 3：适用法律/合同条款（请到官方数据库核对现行有效文本）'] },
        { heading: '📎 证据清单模板', items: [`待核实证据：${evidence}`, '逐项记录：证据名称｜原件/复印件｜页码｜证明目的｜是否齐全', '电子证据是否固定/备份；缺项列待补充'] },
        { heading: '➡️ 下一步动作', items: [`当前阶段「${stage}」：核对最近期限与开庭/提交安排`, '需要补充的证据与需向当事人/法院确认的问题', '完成时间与负责人（团队协作时）'] },
      ],
      alternatives: [
        { title: '只抓最紧急的案件', desc: '案件多时先挑最近有期限的一个集中梳理。', tips: [{ title: '聚焦一个案件', durationOrAmount: '20 分钟', keyPoint: '先排除错过期限的风险' }] },
        { title: '先核对期限再梳理', desc: '时间很紧时先核对所有截止日。', tips: [{ title: '期限优先', durationOrAmount: '10 分钟', keyPoint: '以案卷和法院通知为准' }] },
      ],
      metrics: { items: [{ label: '今日案件任务', value: '4 项' }, { label: '案由/阶段', value: `${caseType} · ${stage}` }, { label: '边界', value: '不替代正式法律意见' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：梳理「${caseType}」时间线，明确争议焦点，待核实证据…` },
      userGoal: `${caseType} ${stage} ${dispute}`,
    };
  }

  // —— 律师：法规与判例检索 ——
  function buildLawSearchPlan(inputs) {
    const field = occVal(inputs, 'field', '合同纠纷');
    const kwRaw = occVal(inputs, 'keyword', '违约金 调整');
    const question = occVal(inputs, 'question', '');
    const query = `${kwRaw} ${field}`.trim();
    return {
      category: '法律检索',
      conclusion: `围绕「${field} · ${kwRaw}」：提炼检索式 → 官方数据库核对现行文本/裁判文书 → 记录要点与待核验点`,
      cardConclusion: `围绕「${field} · ${kwRaw}」：提炼检索式 → 官方数据库核对现行文本/裁判文书 → 记录要点与待核验点`,
      cardReason: `按你输入的「${field} · ${kwRaw}」生成检索式、官方入口与笔记模板；不伪造法条编号/判例结论`,
      reasons: [
        `你填写了领域「${field}」、关键词「${kwRaw}」${question ? '、问题「' + question + '」' : ''}`,
        `检索式建议：${query} + 现行有效 / 司法解释 / 类案；到官方数据库核对`,
        '本地不生成或猜测法条编号与现行条文，检索结果以官方发布为准',
      ],
      tasks: [
        { title: '提炼检索式与关键词', desc: `领域「${field}」+ 关键词「${kwRaw}」；可组合：${query}；并点击上方保存关键词`, amountOrDuration: '5 分钟', tips: '把关键词填到上方并保存', alternatives: ['先用一个最核心的关键词'] },
        { title: '官方数据库检索', desc: '通过上方国家法律法规数据库 / 裁判文书网 / 最高法等入口检索现行文本或公开案例', amountOrDuration: '15 分钟', tips: '优先官方来源，不轻信二手转载', alternatives: ['先查司法解释与指导案例'] },
        { title: '核对现行有效性与版本', desc: '确认发布日期、生效日期、是否修订/废止；记录检索日期', amountOrDuration: '10 分钟', tips: '页面注明版本与生效日期再引用', alternatives: ['记录检索时间，之后复核'] },
        { title: '记录要点与待核验点', desc: `围绕「${kwRaw}」记录来源、要点、疑问，区分已确认与待核验`, amountOrDuration: '5 分钟', tips: '写到下方记录区', alternatives: ['截图保存来源页面并标注日期'] },
      ],
      dailyTips: [
        { title: '检索式', durationOrAmount: '5 分钟', keyPoint: `${query}` },
        { title: '官方入口检索', durationOrAmount: '15 分钟', keyPoint: '核对现行有效版本' },
        { title: '记录要点与待核验', durationOrAmount: '5 分钟', keyPoint: '来源/日期/疑问' },
      ],
      safetyTips: [
        '本工具仅提供检索计划与入口，不替代正式法律意见，不构成对具体案件的专业判断',
        '本地绝不编造法条编号、现行条文或判例结论；请以官方数据库最新文本和原文为准',
        '注意保密：不向非安全环境上传当事人隐私或案卷材料',
      ],
      details: [
        { heading: '检索式与入口', items: [`领域/关键词：${field} · ${kwRaw}`, '国家法律法规数据库：查法律/行政法规现行文本', '中国裁判文书网：公开裁判文书（注意公开与脱敏范围）', '最高人民法院/中国法院网：司法解释、指导性案例与权威发布'] },
        { heading: '核对与记录模板', items: [question ? `待检索问题：${question}` : '待检索问题：____', '来源与链接：____（以官方页面为准）', '现行有效性/版本：待核验', '待与主办律师确认：____'] },
      ],
      alternatives: [
        { title: '只查现行核心规定', desc: '时间紧先确认最核心的一条现行规定。', tips: [{ title: '聚焦核心', durationOrAmount: '10 分钟', keyPoint: '先核对现行有效性' }] },
        { title: '先查类案思路', desc: '优先检索同一案由的公开裁判文书找争议焦点。', tips: [{ title: '类案检索', durationOrAmount: '15 分钟', keyPoint: '记录案号与要点，以原文为准' }] },
      ],
      metrics: { items: [{ label: '检索步骤', value: '4 项' }, { label: '领域/关键词', value: `${field} · ${kwRaw}` }, { label: '核验要求', value: '官方来源 · 现行有效' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：检索「${query}」，官方入口核对现行文本，记录要点…` },
      userGoal: `${field} ${kwRaw} ${question}`,
    };
  }

  // —— 律师：文书 / 庭审准备 ——
  function buildDocPrepPlan(inputs) {
    const docType = occVal(inputs, 'docType', '起诉状/答辩状');
    const points = occVal(inputs, 'points', '请求返还借款及利息');
    return {
      category: '文书管理',
      conclusion: `${docType}（${points}）：先列结构提纲 → 核对当事人/事实/请求/证据 → 检查格式与风险点`,
      cardConclusion: `${docType}（${points}）：先列结构提纲 → 核对当事人/事实/请求/证据 → 检查格式与风险点`,
      cardReason: `按你输入的「${docType} · ${points}」生成结构提纲、检查清单与风险点`,
      reasons: [
        `你填写了文书类型「${docType}」、案件要点「${points}」`,
        '文书出错多在小细节：信息、日期、金额、请求与附件，逐项核对最稳妥',
        '文书内容与程序要求以法律法规、办案要求和主办律师意见为准',
      ],
      tasks: [
        { title: `列出${docType}结构提纲`, desc: `围绕「${points}」列出标题、当事人信息、事实与理由、请求/意见、证据附件`, amountOrDuration: '15 分钟', tips: '先列一级标题，再填要点', alternatives: ['对照模板/同类文书调整提纲'] },
        { title: '核对当事人信息与日期金额', desc: '姓名/名称、证件信息、地址、日期、金额大小写与计算过程', amountOrDuration: '10 分钟', tips: '以证件/原件为准，计算留痕', alternatives: ['只核对最容易错的 3 项'] },
        { title: '检查请求/意见与事实理由对应', desc: `确认${docType}中的请求/观点明确，事实与理由对应证据`, amountOrDuration: '15 分钟', tips: '对照办案要求检查格式与份数', alternatives: ['先检查核心请求/答辩意见'] },
        { title: '检查附件、签字盖章与风险点', desc: '证据目录、附件份数、签字盖章、提交期限；列出对方可能反驳的风险点', amountOrDuration: '10 分钟', tips: '建议同事交叉复核', alternatives: ['只核对附件份数与签字盖章'] },
      ],
      dailyTips: [
        { title: '结构提纲', durationOrAmount: '15 分钟', keyPoint: `围绕「${points}」` },
        { title: '信息/日期/金额', durationOrAmount: '10 分钟', keyPoint: '以原件为准' },
        { title: '附件与风险点', durationOrAmount: '10 分钟', keyPoint: '份数/签字盖章/交叉复核' },
      ],
      safetyTips: [
        '本清单仅作事务提醒，不构成正式法律意见；文书内容与程序以法律法规和办案要求为准',
        '注意保密：文书涉及当事人隐私，避免在非安全环境上传或分享',
        '提交前建议由主办律师或同事交叉复核，引用法条请核对现行有效文本',
      ],
      details: [
        { heading: `${docType}结构提纲`, items: ['标题、当事人信息、案由/事由', `围绕「${points}」列事实与理由`, '请求/意见明确具体', '证据目录与附件清单', '落款、日期、签字盖章'] },
        { heading: '检查清单', items: ['当事人信息与联系方式', '日期、期限与金额（大小写一致）', '附件页数/份数与签字盖章', '提交方式与期限（以法院/办案要求为准）'] },
        { heading: '风险点提示', items: ['事实陈述与证据是否对应', '请求/意见是否明确可执行', '对方可能的抗辩点与准备', '引用条文核对现行有效版本'] },
      ],
      alternatives: [
        { title: '只核对最容易错的 3 项', desc: '时间紧只查当事人信息、日期金额、附件份数。', tips: [{ title: '三项必查', durationOrAmount: '10 分钟', keyPoint: '信息 · 金额 · 附件' }] },
        { title: '同事交叉复核', desc: '和同事互相检查对方的文书。', tips: [{ title: '交叉复核', durationOrAmount: '15 分钟', keyPoint: '换一双眼睛更容易发现问题' }] },
      ],
      metrics: { items: [{ label: '核对项', value: '4 项' }, { label: '文书类型', value: docType }, { label: '原则', value: '提交前交叉复核' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：完成${docType}提纲，核对当事人信息和金额，待修改…` },
      userGoal: `${docType} ${points}`,
    };
  }

  // —— 科研：领域追踪 / 论文阅读 ——
  function buildFieldWatchPlan(inputs) {
    const direction = occVal(inputs, 'direction', '大模型推理加速');
    const kwRaw = occVal(inputs, 'keyword', direction);
    const weeklyGoal = occVal(inputs, 'weeklyGoal', '读论文');
    const query = `${kwRaw} review OR survey`.trim();
    return {
      category: '科研动态',
      conclusion: `围绕「${direction} · ${kwRaw}」：定检索式 → 官方入口查近期文献 → 读 1 篇摘要记 3 条笔记 → 整理 1 个待验证问题`,
      cardConclusion: `围绕「${direction} · ${kwRaw}」：定检索式 → 官方入口查近期文献 → 读 1 篇摘要记 3 条笔记 → 整理 1 个待验证问题`,
      cardReason: `按你填写的研究方向「${direction}」、关键词「${kwRaw}」、本周目标「${weeklyGoal}」生成今日阅读/检索计划（本地不虚构实时论文）`,
      reasons: [
        `你填写了研究方向「${direction}」、关键词「${kwRaw}」、本周目标「${weeklyGoal}」`,
        `检索式示例：${query}；可在 arXiv / Google Scholar / PubMed / 知网 等官方入口使用`,
        '本地不编造实时论文或结论；所有文献以官方数据库检索原文为准',
      ],
      tasks: [
        { title: '确定检索式与关键词', desc: `方向「${direction}」关键词「${kwRaw}」；检索式示例：${query}；并点击上方保存关键词`, amountOrDuration: '5 分钟', tips: '补充英文词/同义词效果更好', alternatives: ['先用 1 个核心关键词'] },
        { title: '官方入口检索近期文献', desc: `用 arXiv / Scholar / PubMed 等入口检索「${kwRaw}」，按时间排序筛选近期综述或高相关论文`, amountOrDuration: '15 分钟', tips: '预印本需甄别未同行评审；核对原文', alternatives: ['只看综述/高被引'] },
        { title: '读 1 篇摘要并记 3 条笔记', desc: '记录研究问题、方法、结论或局限各 1 条', amountOrDuration: '15 分钟', tips: '写到下方记录或文献笔记模块', alternatives: ['只读摘要和结论'] },
        { title: '整理 1 个待验证问题', desc: `结合本周目标「${weeklyGoal}」写下 1 个可验证的小问题或下一步行动`, amountOrDuration: '5 分钟', tips: '越具体越好', alternatives: ['记 1 个不懂的术语待查'] },
      ],
      dailyTips: [
        { title: '检索式与关键词', durationOrAmount: '5 分钟', keyPoint: `${kwRaw}` },
        { title: '官方入口检索', durationOrAmount: '15 分钟', keyPoint: '核对原文与最新状态' },
        { title: '读摘要记笔记', durationOrAmount: '15 分钟', keyPoint: '问题 / 方法 / 结论或局限' },
      ],
      safetyTips: [
        '本地不虚构实时论文、影响因子或引用数据；检索结果以官方数据库和论文原文为准',
        '预印本未经同行评审，引用前核对原文与发表状态',
        '注意文献版权与数据合规，实验安全与伦理以所在机构规定为准',
      ],
      details: [
        { heading: '检索式与入口', items: [`研究方向：${direction}；关键词：${kwRaw}`, `检索式示例：${query}`, 'arXiv：预印本更新快（注意未同行评审）', 'Google Scholar：综合搜索与引用追踪', 'PubMed：生物医学文献；知网：中文文献'] },
        { heading: '今日阅读与笔记模板', items: ['今日阅读：1 篇最相关摘要/综述', '研究问题：____', '方法：____', '结论与局限：____', '待验证问题：____'] },
      ],
      alternatives: [
        { title: '只看一篇综述', desc: '找一篇近期综述快速建立框架。', tips: [{ title: '搜综述', durationOrAmount: '10 分钟', keyPoint: '关键词 + 综述/Review' }] },
        { title: '只记录一个问题', desc: '只找 1 个待验证问题并记下。', tips: [{ title: '提出问题', durationOrAmount: '5 分钟', keyPoint: '写成一句可验证的假设' }] },
      ],
      metrics: { items: [{ label: '研究方向', value: direction }, { label: '关键词', value: kwRaw }, { label: '今日阅读', value: '1 篇摘要' }, { label: '待验证问题', value: '1 个' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：关键词「${kwRaw}」，读 1 篇摘要，笔记 3 条，待验证问题…` },
      userGoal: `${direction} ${kwRaw} ${weeklyGoal}`,
    };
  }

  // —— 科研：实验 / 论文写作 ——
  function buildResearchWritePlan(inputs) {
    const topic = occVal(inputs, 'topic', '钙钛矿稳定性研究');
    const stage = occVal(inputs, 'stage', '实验设计');
    const checklistMap = {
      '实验设计': ['明确研究问题与假设', '确定变量、对照与样本量', '列出材料/设备/数据记录表', '检查安全与伦理审批要求', '预实验/小规模验证'],
      '数据分析': ['整理原始数据并备份', '清洗异常值并记录处理规则', '选择合适统计/分析方法', '绘制关键图表', '记录可复现的分析步骤/代码'],
      '论文写作': ['确定目标期刊/格式', '列提纲：引言/方法/结果/讨论', '先写方法与结果，再写引言与讨论', '检查图表与引用', '请合作者/导师审阅'],
      '投稿': ['核对期刊投稿指南与格式', '准备投稿信/亮点摘要', '整理补充材料与数据声明', '检查作者贡献与利益冲突声明', '记录投稿系统与日期'],
    };
    const checklist = checklistMap[stage] || checklistMap['实验设计'];
    return {
      category: '科研推进',
      conclusion: `课题「${topic}」· ${stage}：按检查清单逐项推进，今天完成 1 个 45 分钟专注块`,
      cardConclusion: `课题「${topic}」· ${stage}：按检查清单逐项推进，今天完成 1 个 45 分钟专注块`,
      cardReason: `按你填写的课题「${topic}」与阶段「${stage}」生成检查清单、时间块与待办`,
      reasons: [`你填写了课题「${topic}」、阶段「${stage}」`, '按阶段拆成检查清单，先完成最关键的一项', '记录原始数据与步骤，保证可复现与可核验'],
      tasks: [
        { title: '确认本阶段最小产出', desc: `为「${topic}」的「${stage}」写下一个今天可验证的小产出`, amountOrDuration: '5 分钟', tips: '越具体越好', alternatives: ['只定一个 25 分钟目标'] },
        { title: `${stage}·核心任务`, desc: checklist[0] + '；' + (checklist[1] || ''), amountOrDuration: '45 分钟', tips: '专注执行，卡住先记下', alternatives: ['用 25 分钟先做第一小步'] },
        { title: '核对检查清单剩余项', desc: checklist.slice(2).join('；') || '整理记录与下一步', amountOrDuration: `${Math.max(10, (checklist.length - 2) * 5)} 分钟`, tips: '逐项打勾，缺项标记待补', alternatives: ['先核对与今天产出相关的一项'] },
        { title: '记录结果与下一步', desc: '记录数据/问题/结论，写下明天从哪继续', amountOrDuration: '10 分钟', tips: '保存原始记录并备份', alternatives: ['写一句下一步提醒'] },
      ],
      dailyTips: [
        { title: '定最小产出', durationOrAmount: '5 分钟', keyPoint: `${stage}可验证成果` },
        { title: '专注块', durationOrAmount: '45 分钟', keyPoint: '手机静音，只做一件' },
        { title: '检查清单与记录', durationOrAmount: '10 分钟', keyPoint: '逐项打勾，记录下一步' },
      ],
      safetyTips: ['实验操作遵守实验室安全规范与伦理要求，不单独进行危险操作', '数据与代码定期备份，保留原始记录以便核验', '写作引用他人成果需核对原文并规范引用，AI 生成内容需人工核验'],
      details: [
        { heading: `${stage}·检查清单（课题：${topic}）`, items: checklist },
        { heading: '时间块与记录', items: ['今天安排 1 个 45 分钟专注块', '记录本轮产出、卡点与下一步', '每周回顾进度与待验证问题'] },
      ],
      alternatives: [
        { title: '25 分钟迷你块', desc: '状态不好时先用 25 分钟开始。', tips: [{ title: '25 分钟起步', durationOrAmount: '25 分钟', keyPoint: '只做一个小步骤' }] },
        { title: '先整理数据/文献', desc: '不想做难任务时，先整理数据或读文献。', tips: [{ title: '整理已有结果', durationOrAmount: '30 分钟', keyPoint: '整理清楚也是进展' }] },
      ],
      metrics: { items: [{ label: '课题', value: topic }, { label: '阶段', value: stage }, { label: '今日专注块', value: '1 个' }, { label: '清单项', value: `${checklist.length} 项` }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：${topic}·${stage}，完成___，记录/卡点…` },
      userGoal: `${topic} ${stage}`,
    };
  }

  // —— 上班族 / 自由职业 / 其他：今日日程拆解 ——
  function buildDayPlan(inputs) {
    const topTask = occVal(inputs, 'topTask', '今天最重要的一件事');
    const hours = occVal(inputs, 'availableHours', '4~6 小时');
    const fixed = occVal(inputs, 'fixedItems', '');
    return {
      category: '日程规划',
      conclusion: `今日日程拆解：上午先用 45 分钟推进「${topTask}」，杂事集中到下午处理，下班前 10 分钟复盘`,
      cardConclusion: `今日日程拆解：上午先用 45 分钟推进「${topTask}」，杂事集中到下午处理，下班前 10 分钟复盘`,
      cardReason: `按你填写的「${topTask} · 可用 ${hours}」生成时间块与待办拆解${fixed ? '（固定日程：' + fixed + '）' : ''}`,
      reasons: [`你填写了今日最重要事项「${topTask}」、可用时间「${hours}」`, '先安排最重要的事，杂事集中处理，避免被消息切碎', fixed ? `已考虑固定日程：${fixed}` : '固定会议/日程可填在输入框里，生成时自动避开'],
      tasks: [
        { title: '定好今日 3 件事', desc: `最重要：「${topTask}」；再选 2 件次要事项`, amountOrDuration: '5 分钟', tips: '只写 3 件，避免贪多', alternatives: ['只定最重要的一件事'] },
        { title: '上午 45 分钟深度工作块', desc: `关消息，只推进「${topTask}」`, amountOrDuration: '45 分钟', tips: fixed ? `避开固定日程：${fixed}` : '选一个不被打扰的时段', alternatives: ['先用 25 分钟起步'] },
        { title: '集中处理消息与杂事', desc: '固定一个时段集中回消息、处理零碎事务，别边工作边回', amountOrDuration: '30 分钟', tips: '能 2 分钟做完的顺手做', alternatives: ['只先处理紧急的 2 件'] },
        { title: '下班前复盘与列明日计划', desc: '写下今天完成了什么、明天的第一件事', amountOrDuration: '10 分钟', tips: '记录到下方', alternatives: ['只写一句明天的第一件事'] },
      ],
      dailyTips: [
        { title: '定 3 件事', durationOrAmount: '5 分钟', keyPoint: `最重要：${topTask}` },
        { title: '深度工作块', durationOrAmount: '45 分钟', keyPoint: '关消息，只做一件' },
        { title: '下班前复盘', durationOrAmount: '10 分钟', keyPoint: '列明日第一件事' },
      ],
      safetyTips: ['日程别排太满，给通勤、吃饭和休息留出时间', '长时间对着屏幕每 45 分钟起身活动、远眺', '涉及重要承诺/合同/财务的决定，确认清楚后再回复'],
      details: [
        { heading: '今日时间块模板', items: [`上午：${topTask}（45 分钟深度块）${fixed ? '；固定日程：' + fixed : ''}`, '中午：吃饭+短暂休息，别边吃边工作', '下午：集中处理消息/杂事/沟通', '下班前 10 分钟：复盘+列明日第一件事'] },
        { heading: '拆解技巧', items: ['把「' + topTask + '」拆成 2~3 个小步骤', '能 2 分钟做完的杂事立刻做或统一集中做', '给每件事设一个明确的结束条件'] },
      ],
      alternatives: [
        { title: '半天冲刺版', desc: '只有半天时间就只保留最重要事项和复盘。', tips: [{ title: '半天日程', durationOrAmount: '半天', keyPoint: '只做最重要的一项+跟进消息' }] },
        { title: '忙碌会议日版', desc: '会议多时只安排 1 个 25 分钟深 度块，其余时间处理会议事项。', tips: [{ title: '25 分钟深度块', durationOrAmount: '25 分钟', keyPoint: '会议间隙推进最重要事项' }] },
      ],
      metrics: { items: [{ label: '今日最重要', value: topTask }, { label: '可用时间', value: hours }, { label: '任务数', value: '4 项' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：完成「${topTask}」深度块，处理消息，复盘…` },
      userGoal: `${topTask} ${hours}`,
    };
  }

  // —— 上班族 / 自由职业 / 其他：周报复盘 ——
  function buildWeeklyReviewPlan(inputs) {
    const done = occVal(inputs, 'done', '完成本周重点事项');
    const blockers = occVal(inputs, 'blockers', '');
    const nextWeek = occVal(inputs, 'nextWeek', '推进下周核心目标');
    return {
      category: '周报复盘',
      conclusion: `周报复盘：用「完成 → 问题 → 下周计划」三段写一页纸，重点突出「${done}」`,
      cardConclusion: `周报复盘：用「完成 → 问题 → 下周计划」三段写一页纸，重点突出「${done}」`,
      cardReason: `按你填写的本周完成「${done}」与下周重点「${nextWeek}」生成周报提纲与检查清单`,
      reasons: [`你填写了本周完成「${done}」、下周重点「${nextWeek}」`, '周报三段式：结果先行、问题说清、下周可执行', blockers ? `已记录本周卡点：${blockers}` : '遇到卡点也建议写 1~2 条，方便复盘'],
      tasks: [
        { title: '整理本周完成事项', desc: `把「${done}」拆成 3~5 条带结果的条目`, amountOrDuration: '10 分钟', tips: '尽量用数字/结果描述', alternatives: ['只列 3 条最重要的'] },
        { title: '记录问题与卡点', desc: blockers ? `整理：${blockers}` : '写下本周遇到的问题、原因和需要的支持', amountOrDuration: '5 分钟', tips: '说事实和影响，不抱怨', alternatives: ['只写 1 个最大卡点'] },
        { title: '写出下周重点与计划', desc: `围绕「${nextWeek}」列 3 件下周要做的事和时间点`, amountOrDuration: '10 分钟', tips: '每件事可执行、可检查', alternatives: ['只定下周最重要的 2 件事'] },
        { title: '写成一页周报并发送', desc: '合并成周报草稿，检查错别字和数字后发送/存档', amountOrDuration: '10 分钟', tips: '记录到下方并发送', alternatives: ['先把草稿发给同事/负责人看'] },
      ],
      dailyTips: [
        { title: '整理本周完成', durationOrAmount: '10 分钟', keyPoint: `${done}` },
        { title: '问题与卡点', durationOrAmount: '5 分钟', keyPoint: '事实 + 需要支持' },
        { title: '下周重点', durationOrAmount: '10 分钟', keyPoint: `${nextWeek}` },
      ],
      safetyTips: ['周报中涉及客户/同事隐私或敏感数据时注意脱敏与保密', '对外发送前核对数字与事实，避免夸大或误报', '需要跨部门协作的事项提前沟通，别只在周报里“提需求”'],
      details: [
        { heading: '周报三段式模板', items: [`一、本周完成：${done}（列结果与数字）`, `二、问题与卡点：${blockers || '待补充'}`, `三、下周计划：${nextWeek}（列出 3 件事+时间点）`] },
        { heading: '写好周报的技巧', items: ['结果先行：先说做成了什么，再说过程', '数字化：数量、进度、时间节点', '问题要带所需支持或下一步方案'] },
      ],
      alternatives: [
        { title: '3 行极简周报', desc: '时间紧就写 3 行：完成/问题/下周。', tips: [{ title: '3 行周报', durationOrAmount: '5 分钟', keyPoint: '每段 1 句话' }] },
        { title: '只写问题解决', desc: '这周主要在解决问题，就围绕问题-原因-进展来写。', tips: [{ title: '问题复盘', durationOrAmount: '10 分钟', keyPoint: '事实·原因·下一步' }] },
      ],
      metrics: { items: [{ label: '本周完成', value: done }, { label: '下周重点', value: nextWeek }, { label: '结构', value: '完成/问题/下周计划' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
      recordFields: { placeholder: `如：周报已发送，本周完成「${done}」，下周重点…` },
      userGoal: `${done} ${blockers} ${nextWeek}`,
    };
  }

  const OCCUPATION_MODULE_SPECS = {
    teacher: [
      { moduleId: 'prepare_lesson', title: '备课助手', icon: 'note', color: '#60798C', subtitle: '输入学段/学科/课题/时长，按学段生成课堂流程、提问、练习与作业',
        inputFields: [
          { key: 'grade', label: '教学学段 / 年级', type: 'text', default: '初二', placeholder: '如：幼儿园中班 / 小学三年级 / 初二' },
          { key: 'subject', label: '学科', type: 'text', default: '数学', placeholder: '如：数学' },
          { key: 'topic', label: '授课内容 / 课题', type: 'text', default: '勾股定理', placeholder: '如：勾股定理 / 数字简单加法' },
          { key: 'minutes', label: '课时时长（分钟，留空按学段默认）', type: 'number', default: '', placeholder: '留空：幼儿园15 / 小学低25 / 初中40 / 高中45' },
          { key: 'method', label: '教学方式', type: 'select', options: ['讲练结合', '讲授', '小组探究', '复习课', '游戏化实物'], default: '讲练结合' },
          { key: 'level', label: '学情 / 分层需求（可选）', type: 'text', default: '', placeholder: '如：基础较弱 / 需要拔高' },
        ],
        defaultPlan: '默认示例：初二数学《勾股定理》40 分钟讲练结合', generatePlan: buildLessonPlan },
      { moduleId: 'classroom_mgmt', title: '课堂与班级管理', icon: 'heart', color: '#C77BC4', subtitle: '输入学段与问题场景，给出沟通步骤、话术与注意事项',
        inputFields: [
          { key: 'stage', label: '学段', type: 'select', options: ['小学', '初中', '高中', '中职'], default: '初中' },
          { key: 'scene', label: '问题场景', type: 'select', options: ['学生走神', '课堂纪律', '家校沟通', '作业拖欠'], default: '学生走神' },
          { key: 'note', label: '补充说明（可选）', type: 'text', default: '', placeholder: '如：最近一次月考后情绪低落' },
        ],
        defaultPlan: '通用沟通四步法', generatePlan: buildClassroomPlan },
    ],
    student: [
      { moduleId: 'paper_search', title: '论文查找', icon: 'note', color: '#4C8C7A', subtitle: '输入专业/主题/截止时间/篇幅，生成检索式、入口、阅读与提纲',
        inputFields: [
          { key: 'major', label: '专业（可选）', type: 'text', default: '', placeholder: '如：计算机科学' },
          { key: 'topic', label: '论文主题 / 关键词', type: 'text', default: '大语言模型 教育应用', placeholder: '如：大语言模型 教育应用' },
          { key: 'deadline', label: '截止时间', type: 'text', default: '本周', placeholder: '如：两周后 / 6月15日' },
          { key: 'lengthType', label: '论文类型 / 篇幅', type: 'select', options: ['课程论文', '文献综述', '毕业论文', '期刊论文'], default: '课程论文' },
          { key: 'needs', label: '需要（可选）', type: 'text', default: '', placeholder: '如：需要研究方法 / 创新点' },
        ],
        defaultPlan: '通用检索式 + 阅读提纲', generatePlan: buildPaperSearchPlan },
      { moduleId: 'exam_plan', title: '备考计划', icon: 'school', color: '#60798C', subtitle: '输入科目/考试时间/每天时长，生成阶段计划与今日任务',
        inputFields: [
          { key: 'subject', label: '科目 / 考试', type: 'text', default: '考研英语', placeholder: '如：考研英语 / 高数' },
          { key: 'examDate', label: '考试日期 / 剩余天数', type: 'text', default: '30天后', placeholder: '如：30天 / 2027-01-10' },
          { key: 'dailyMinutes', label: '每天可用时长（分钟）', type: 'number', default: '60', placeholder: '默认 60' },
        ],
        defaultPlan: '30 天三阶段备考模板', generatePlan: buildExamPlanOcc },
    ],
    lawyer: [
      { moduleId: 'case_timeline', title: '案件梳理 · 时间线', icon: 'check', color: '#5C7A8A', subtitle: '输入案由/阶段/争议焦点/待核实证据，生成时间线与下一步',
        inputFields: [
          { key: 'caseType', label: '案由', type: 'text', default: '民间借贷纠纷', placeholder: '如：民间借贷纠纷' },
          { key: 'stage', label: '案件阶段', type: 'select', options: ['接案评估', '立案准备', '庭前准备', '庭审', '判决后/执行'], default: '庭前准备' },
          { key: 'dispute', label: '核心争议', type: 'text', default: '借款是否实际交付', placeholder: '如：借款是否实际交付' },
          { key: 'evidence', label: '待核实证据（可选）', type: 'text', default: '', placeholder: '如：转账记录 / 借条原件' },
        ],
        defaultPlan: '通用案件时间线与证据清单模板', generatePlan: buildCaseTimelinePlan },
      { moduleId: 'law_search', title: '法规与判例检索', icon: 'note', color: '#5C7A8A', subtitle: '输入领域/关键词/问题，生成检索式与官方数据库入口',
        inputFields: [
          { key: 'field', label: '法律领域', type: 'select', options: ['合同纠纷', '民间借贷', '劳动纠纷', '婚姻家事', '侵权责任', '公司与合规', '其他'], default: '合同纠纷' },
          { key: 'keyword', label: '关键词', type: 'text', default: '违约金 调整', placeholder: '如：违约金 调整' },
          { key: 'question', label: '具体问题（可选）', type: 'text', default: '', placeholder: '如：违约金过高如何调整' },
        ],
        defaultPlan: '通用检索式与官方入口', generatePlan: buildLawSearchPlan },
      { moduleId: 'doc_checklist', title: '文书与庭审准备', icon: 'note', color: '#8A7D6B', subtitle: '输入文书类型/案件要点，生成结构提纲、检查清单与风险点',
        inputFields: [
          { key: 'docType', label: '文书类型', type: 'select', options: ['起诉状', '答辩状', '代理词', '庭审提纲', '证据目录', '其他文书'], default: '起诉状' },
          { key: 'points', label: '案件要点', type: 'text', default: '请求返还借款及利息', placeholder: '如：请求返还借款及利息' },
        ],
        defaultPlan: '通用文书结构提纲与核对清单', generatePlan: buildDocPrepPlan },
    ],
    researcher: [
      { moduleId: 'field_watch', title: '领域追踪与阅读', icon: 'sun', color: '#6B57D6', subtitle: '输入研究方向/关键词/本周目标，生成检索式与今日阅读计划',
        inputFields: [
          { key: 'direction', label: '研究方向', type: 'text', default: '大模型推理加速', placeholder: '如：大模型推理加速' },
          { key: 'keyword', label: '关键词', type: 'text', default: '', placeholder: '如：LLM reasoning' },
          { key: 'weeklyGoal', label: '本周目标', type: 'select', options: ['读论文', '实验', '写作', '投稿'], default: '读论文' },
        ],
        defaultPlan: '通用检索式 + 今日阅读 + 笔记模板', generatePlan: buildFieldWatchPlan },
      { moduleId: 'research_write', title: '实验 / 论文写作', icon: 'fitness', color: '#60798C', subtitle: '输入课题/阶段，生成检查清单、时间块与待办',
        inputFields: [
          { key: 'topic', label: '课题 / 论文题目', type: 'text', default: '钙钛矿稳定性研究', placeholder: '如：钙钛矿稳定性研究' },
          { key: 'stage', label: '当前阶段', type: 'select', options: ['实验设计', '数据分析', '论文写作', '投稿'], default: '实验设计' },
        ],
        defaultPlan: '通用科研阶段检查清单', generatePlan: buildResearchWritePlan },
    ],
    office: [
      { moduleId: 'day_plan', title: '今日日程拆解', icon: 'check', color: '#4C8C7A', subtitle: '输入今日最重要事项/可用时间，生成时间块与待办拆解',
        inputFields: [
          { key: 'topTask', label: '今天最重要的一件事', type: 'text', default: '完成项目方案初稿', placeholder: '如：完成项目方案初稿' },
          { key: 'availableHours', label: '可用时间', type: 'select', options: ['2~4 小时', '4~6 小时', '6~8 小时'], default: '4~6 小时' },
          { key: 'fixedItems', label: '固定日程（可选）', type: 'text', default: '', placeholder: '如：10:00 周会 / 14:00 客户沟通' },
        ],
        defaultPlan: '通用日程拆解模板', generatePlan: buildDayPlan },
      { moduleId: 'weekly_review', title: '周报复盘', icon: 'note', color: '#60798C', subtitle: '输入本周完成/卡点/下周重点，生成一页周报提纲',
        inputFields: [
          { key: 'done', label: '本周完成', type: 'text', default: '完成方案评审并上线', placeholder: '如：完成方案评审并上线' },
          { key: 'blockers', label: '问题与卡点（可选）', type: 'text', default: '', placeholder: '如：数据接口延迟' },
          { key: 'nextWeek', label: '下周重点', type: 'text', default: '完成二期开发', placeholder: '如：完成二期开发' },
        ],
        defaultPlan: '周报三段式模板', generatePlan: buildWeeklyReviewPlan },
    ],
    freelance: [
      { moduleId: 'day_plan', title: '今日日程拆解', icon: 'check', color: '#4C8C7A', subtitle: '输入今日最重要事项/可用时间，生成时间块与待办拆解',
        inputFields: [
          { key: 'topTask', label: '今天最重要的一件事', type: 'text', default: '今天最重要的一件事', placeholder: '如：交付设计稿初稿' },
          { key: 'availableHours', label: '可用时间', type: 'select', options: ['2~4 小时', '4~6 小时', '6~8 小时'], default: '4~6 小时' },
          { key: 'fixedItems', label: '固定日程（可选）', type: 'text', default: '', placeholder: '如：15:00 客户视频沟通' },
        ],
        defaultPlan: '通用日程拆解模板', generatePlan: buildDayPlan },
      { moduleId: 'weekly_review', title: '周报复盘', icon: 'note', color: '#60798C', subtitle: '输入本周完成/卡点/下周重点，生成一页周报提纲',
        inputFields: [
          { key: 'done', label: '本周完成', type: 'text', default: '完成两个项目交付', placeholder: '如：完成两个项目交付' },
          { key: 'blockers', label: '问题与卡点（可选）', type: 'text', default: '', placeholder: '如：回款延迟' },
          { key: 'nextWeek', label: '下周重点', type: 'text', default: '联系新客户/推进报价', placeholder: '如：联系新客户/推进报价' },
        ],
        defaultPlan: '周报三段式模板', generatePlan: buildWeeklyReviewPlan },
    ],
    other: [
      { moduleId: 'day_plan', title: '今日日程拆解', icon: 'check', color: '#4C8C7A', subtitle: '输入今日最重要事项/可用时间，生成时间块与待办拆解',
        inputFields: [
          { key: 'topTask', label: '今天最重要的一件事', type: 'text', default: '今天最重要的一件事', placeholder: '如：完成学习计划' },
          { key: 'availableHours', label: '可用时间', type: 'select', options: ['2~4 小时', '4~6 小时', '6~8 小时'], default: '4~6 小时' },
          { key: 'fixedItems', label: '固定日程（可选）', type: 'text', default: '', placeholder: '如：预约 / 上课' },
        ],
        defaultPlan: '通用日程拆解模板', generatePlan: buildDayPlan },
      { moduleId: 'weekly_review', title: '周报复盘', icon: 'note', color: '#60798C', subtitle: '输入本周完成/卡点/下周重点，生成一页周报提纲',
        inputFields: [
          { key: 'done', label: '本周完成', type: 'text', default: '读完两本书', placeholder: '如：读完两本书' },
          { key: 'blockers', label: '问题与卡点（可选）', type: 'text', default: '', placeholder: '如：时间安排太散' },
          { key: 'nextWeek', label: '下周重点', type: 'text', default: '完成课程作业', placeholder: '如：完成课程作业' },
        ],
        defaultPlan: '周报三段式模板', generatePlan: buildWeeklyReviewPlan },
    ],
  };

  // 把自然语言需求解析成各职业模块的结构化输入（对象 / 场景 / 约束），供“按需求生成方案”使用
  function goalToOccupationInputs(occupationId, moduleId, goalText, baseInputs) {
    const base = Object.assign({}, baseInputs || {});
    const t = String(goalText || '').trim();
    if (!t) return base;
    const pick = (re, dflt) => { const m = t.match(re); return m ? m[0] : dflt; };
    if (moduleId === 'prepare_lesson') return parseLessonInputs(t, { level: base.level || '' });
    if (moduleId === 'classroom_mgmt') {
      if (/小学/.test(t)) base.stage = '小学';
      else if (/高中/.test(t)) base.stage = '高中';
      else if (/中职/.test(t)) base.stage = '中职';
      else if (/初中/.test(t)) base.stage = '初中';
      base.scene = pick(/走神|注意力|纪律|吵闹|家校|家长|作业/, base.scene || '学生走神');
      if (/家长|家校/.test(t)) base.scene = '家校沟通';
      else if (/作业/.test(t)) base.scene = '作业拖欠';
      else if (/纪律|吵闹/.test(t)) base.scene = '课堂纪律';
      else if (/走神|注意力/.test(t)) base.scene = '学生走神';
      base.note = t;
      return base;
    }
    if (moduleId === 'paper_search') {
      const major = t.match(/专业[:：]?\s*([\u4e00-\u9fa5A-Za-z]{2,12})/);
      if (major) base.major = major[1];
      const timing = t.match(/(近?[一二两三四五六七八九十\d]+\s*(天|周|个月)(后|内)?|下周|本周|月底|下月|明天)/);
      if (timing) base.deadline = timing[0];
      const lt = t.match(/文献综述|毕业论文|期刊论文|课程论文|开题报告/);
      if (lt) base.lengthType = lt[0] === '开题报告' ? '课程论文' : lt[0];
      const clean = t.replace(/专业[:：]?\s*[\u4e00-\u9fa5A-Za-z]{2,12}/g, ' ').replace(/(近?[一二两三四五六七八九十\d]+\s*(天|周|个月)(后|内)?|下周|本周|月底|下月|明天)/g, ' ').replace(/文献综述|毕业论文|期刊论文|课程论文|开题报告/g, ' ').replace(/帮我|我要|我想|需要|写一篇|写个|写|找|查|检索|文献|论文|关于|有关|主题是|课题是|截止|前完成|之后|以后|后/g, ' ').replace(/[，。,.!！?？:：]/g, ' ').replace(/\s+/g, ' ').trim();
      if (clean.length >= 2) base.topic = clean.slice(0, 40);
      return base;
    }
    if (moduleId === 'exam_plan') {
      const subj = t.replace(/备考|复习|准备|考试|冲刺|计划|每天|每日|安排|\d+\s*(天|周|个月|小时|分钟|h|min)(后|内)?/g, ' ').replace(/[，。,.!！?？:：]/g, ' ').replace(/^[后内外的是要\s]+|[后内外的是要\s]+$/g, '').replace(/\s+/g, ' ').trim();
      if (subj.length >= 1) base.subject = subj.slice(0, 20);
      const d = t.match(/(\d{1,3})\s*天(后|内)?/);
      if (d) base.examDate = d[1] + '天后';
      const h = t.match(/(\d{1,2}(?:\.\d)?)\s*(小时|h)/i);
      if (h) base.dailyMinutes = String(Math.round(parseFloat(h[1]) * 60));
      else { const m = t.match(/(\d{1,3})\s*(分钟|min)/i); if (m) base.dailyMinutes = m[1]; }
      return base;
    }
    if (moduleId === 'case_timeline') {
      const ct = t.match(/民间借贷|买卖合同|合同纠纷|劳动争议|劳动纠纷|离婚|婚姻家事|婚姻|家事|交通事故|侵权责任|侵权|股权|公司|建设工程|知识产权|民间借贷纠纷/);
      const caseMap = { '民间借贷': '民间借贷纠纷', '买卖合同': '买卖合同纠纷', '劳动': '劳动争议', '劳动争议': '劳动争议', '劳动纠纷': '劳动争议', '离婚': '婚姻家事纠纷', '婚姻家事': '婚姻家事纠纷', '婚姻': '婚姻家事纠纷', '家事': '婚姻家事纠纷', '交通事故': '交通事故责任纠纷', '侵权责任': '侵权责任纠纷', '侵权': '侵权责任纠纷', '股权': '股权纠纷', '公司': '公司纠纷', '建设工程': '建设工程合同纠纷', '知识产权': '知识产权纠纷' };
      if (ct) base.caseType = caseMap[ct[0]] || ct[0];
      if (/接案/.test(t)) base.stage = '接案评估';
      else if (/立案/.test(t)) base.stage = '立案准备';
      else if (/庭前/.test(t)) base.stage = '庭前准备';
      else if (/开庭|庭审/.test(t)) base.stage = '庭审';
      else if (/判决|执行/.test(t)) base.stage = '判决后/执行';
      let dispute = t.replace(/接案评估|立案准备|庭前准备|判决后\/执行|接案|立案|庭前|开庭|庭审|执行/g, ' ').replace(/争议焦点|争议是|争议为|争议|焦点是|焦点为|焦点/g, ' ').replace(/[，。,.!！?？:：]/g, ' ').replace(/\s+/g, ' ').trim();
      if (ct) dispute = dispute.replace(ct[0], ' ').replace(/纠纷|争议/g, ' ').replace(/\s+/g, ' ').trim();
      base.dispute = dispute || t;
      return base;
    }
    if (moduleId === 'law_search') {
      const f = t.match(/合同|借贷|劳动|婚姻|离婚|家事|侵权|公司|合规|知识产权|交通事故/);
      if (f) { const map = { '合同': '合同纠纷', '借贷': '民间借贷', '劳动': '劳动纠纷', '婚姻': '婚姻家事', '离婚': '婚姻家事', '家事': '婚姻家事', '侵权': '侵权责任', '公司': '公司与合规', '合规': '公司与合规', '知识产权': '侵权责任', '交通事故': '侵权责任' }; base.field = map[f[0]] || base.field; }
      base.keyword = t.replace(/帮我|找|查|检索|法条|法规|判例|案例|关于|有关|的法律规定|规定/g, ' ').replace(/[，。,.!！?？]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30) || t.slice(0, 30);
      base.question = t;
      return base;
    }
    if (moduleId === 'doc_checklist') {
      const dt = t.match(/起诉状|答辩状|代理词|庭审提纲|证据目录/);
      if (dt) base.docType = dt[0];
      let pts = t.replace(/帮我|帮忙|请(?=帮|准备|写|起草|给)|准备|起草|写|一份|一个|的/g, ' ').replace(/[，。,.!！?？:：]/g, ' ').replace(/\s+/g, ' ').trim();
      if (dt) pts = pts.replace(dt[0], ' ').replace(/\s+/g, ' ').trim();
      base.points = pts || t;
      return base;
    }
    if (moduleId === 'field_watch') {
      base.direction = t.replace(/帮我|追踪|关注|阅读|读论文|看论文|这周|本周|需要|想/g, ' ').replace(/[，。,.!！?？]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30) || t.slice(0, 30);
      if (/实验/.test(t)) base.weeklyGoal = '实验';
      else if (/写作|论文|稿/.test(t)) base.weeklyGoal = '写作';
      else if (/投稿/.test(t)) base.weeklyGoal = '投稿';
      else base.weeklyGoal = '读论文';
      return base;
    }
    if (moduleId === 'research_write') {
      base.topic = t.replace(/初稿|草稿|终稿|修改|润色|帮我|我要|准备|写|论文|实验|课题/g, ' ').replace(/[，。,.!！?？]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || t.slice(0, 40);
      if (/实验|设计/.test(t)) base.stage = '实验设计';
      else if (/数据|分析/.test(t)) base.stage = '数据分析';
      else if (/写|论文|初稿|稿/.test(t)) base.stage = '论文写作';
      else if (/投稿|期刊/.test(t)) base.stage = '投稿';
      return base;
    }
    if (moduleId === 'day_plan') {
      const h = t.match(/(\d{1,2})\s*小时/);
      if (h) { const n = parseInt(h[1], 10); base.availableHours = n <= 4 ? '2~4 小时' : (n <= 6 ? '4~6 小时' : '6~8 小时'); }
      base.topTask = t.replace(/\d{1,2}(?:\.\d)?\s*(小时|h|分钟)/gi, ' ').replace(/今天|今日|帮我|安排|计划|拆解|只有|还有|仅有|大概|约|需要|要/g, ' ').replace(/[，。,.!！?？]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || t;
      return base;
    }
    if (moduleId === 'weekly_review') {
      const nw = t.match(/下周(?:重点|计划|要做|安排|目标)?[:：]?\s*([^，。,.!！?？]+)/);
      if (nw) base.nextWeek = nw[1].trim().slice(0, 40);
      const bl = t.match(/(?:卡点|问题|阻塞|困难)(?:是|：|:)?\s*([^，。,.!！?？]+)/);
      if (bl && !/本周完成/.test(bl[1])) base.blockers = bl[1].trim().slice(0, 40);
      const donePart = t.split(/下周/)[0].replace(/写|周报|复盘|本周|这周|总结|完成了?/g, ' ').replace(/[，。,.!！?？]/g, ' ').replace(/\s+/g, ' ').trim();
      base.done = donePart.slice(0, 40) || t;
      return base;
    }
    return base;
  }

  function buildOccupationSpecModule(occupationId, spec, inputs) {
    const normalized = {};
    (spec.inputFields || []).forEach(f => { normalized[f.key] = occVal(inputs, f.key, f.default || ''); });
    const raw = spec.generatePlan(normalized);
    const now = new Date().toISOString();
    const p = finalizeCustomPlan(Object.assign({
      type: 'habit', name: spec.title, title: spec.title, category: spec.category || '职业模块',
      icon: spec.icon || 'star', color: spec.color || '#0E7490', keywords: [spec.title, occupationId],
    }, raw), { name: spec.title, userGoal: raw.userGoal || spec.title, text: spec.title });
    p.occupationId = occupationId;
    p.presetId = spec.moduleId;
    p.planVersion = 2;
    if (spec.subtitle) p.subtitle = spec.subtitle;
    if (spec.lookup) p.lookup = spec.lookup;
    return {
      id: 'occ_' + occupationId + '_' + spec.moduleId,
      presetId: spec.moduleId, occupationId, presetVersion: 2,
      name: spec.title, icon: spec.icon || p.icon || 'star', color: spec.color || p.color || '#0E7490',
      category: p.category, subtitle: spec.subtitle || '',
      inputFields: spec.inputFields || [], moduleInputs: normalized,
      goalInput: '', plan: p, checkIns: {}, records: {}, taskDone: {},
    };
  }

  // 根据职业模块 + 用户输入重新生成 ModulePlan（供弹窗“生成方案”按钮调用）
  function generateOccupationModulePlan(occupationId, moduleId, inputs) {
    const spec = (OCCUPATION_MODULE_SPECS[occupationId] || []).find(s => s.moduleId === moduleId);
    if (!spec) return null;
    const cm = buildOccupationSpecModule(occupationId, spec, inputs || {});
    return { plan: cm.plan, inputs: cm.moduleInputs };
  }

  // 预置职业模块（本质是 CustomModulePlan，统一引擎生成并缓存）
  function buildOccupationPresetModulesBase(occupationId) {
    const now = new Date().toISOString();
    const mk = (presetId, def) => {
      const p = finalizeCustomPlan(Object.assign({
        type: 'habit',
        name: def.name,
        title: def.name,
        icon: def.icon || 'star',
        color: def.color || '#0E7490',
        category: def.category || '职业模块',
        keywords: [def.name, occupationId],
        highlights: def.lookup ? { lookup: def.lookup } : undefined,
      }, def.plan), { name: def.name, userGoal: def.plan.userGoal || def.name, text: def.name });
      p.occupationId = occupationId;
      p.presetId = presetId;
      if (def.lookup) p.lookup = def.lookup;
      return {
        id: 'occ_' + occupationId + '_' + presetId,
        presetId,
        occupationId,
        name: def.name,
        icon: def.icon || p.icon || 'star',
        color: def.color || p.color || '#0E7490',
        category: p.category,
        goalInput: '',
        plan: p,
        checkIns: {},
        records: {},
        taskDone: {},
      };
    };

    if (occupationId === 'teacher') {
      return [mk('teacher_health', {
        name: '嗓音与久站护理', icon: 'heart', color: '#C09358', category: '职业健康',
        plan: {
          conclusion: '今天护嗓 + 久站放松：课间喝温水、课后拉伸，别硬扛',
          cardConclusion: '今天护嗓 + 久站放松：课间喝温水、课后拉伸，别硬扛',
          cardReason: '老师每天说话多、站立久，课堂间隙的小动作能减少声带与腰腿疲劳',
          reasons: ['你选择了「老师」，已按用嗓和久站特点生成护理方案', '课间 2 分钟的小动作比硬撑更有效'],
          tasks: [
            { title: '课间喝温水', desc: '小口慢饮，每节课后 100~200ml，避免冰水和过浓的茶', amountOrDuration: '课间 · 1 杯', tips: '嗓干时先喝几口温水再说话', alternatives: ['自备保温杯，放讲台随手可拿'] },
            { title: '课间踝泵与伸展', desc: '勾脚伸腿 10 次，伸展小腿与腰背，缓解久站', amountOrDuration: '2 分钟', tips: '扶着讲台或墙保持平衡', alternatives: ['坐着做踝泵 20 次'] },
            { title: '课堂发声小技巧', desc: '讲课降一点调门、放慢语速，少清嗓，用气息带声音', amountOrDuration: '课堂上', tips: '需要大声时用扩音器，别吼', alternatives: ['提前写好板书/课件，减少连续讲话'] },
            { title: '课后放松', desc: '热敷或轻揉小腿、肩颈 5 分钟', amountOrDuration: '5 分钟', tips: '晚上早点休息，少熬夜', alternatives: ['睡前温水泡脚 10 分钟'] },
          ],
          dailyTips: [
            { title: '课间喝温水', durationOrAmount: '1 杯', keyPoint: '小口慢饮，避免冰水' },
            { title: '课间踝泵与伸展', durationOrAmount: '2 分钟', keyPoint: '勾脚伸腿，缓解久站' },
            { title: '课后放松', durationOrAmount: '5 分钟', keyPoint: '热敷或轻揉小腿肩颈' },
          ],
          safetyTips: [
            '持续声嘶超过 2 周、咽喉疼痛明显或反酸烧心，请到耳鼻喉科就诊',
            '久站后小腿肿胀疼痛、静脉曲张明显时应减少站立并及时就医',
            '不要靠含片/喉糖硬撑过度用嗓，多喝温水才是根本',
          ],
          details: [
            { heading: '护嗓要点', items: ['课间喝温水，小口慢饮', '讲课降调慢语速，少清嗓', '需要大声时用扩音器，别硬吼', '避免烟酒和辛辣刺激'] },
            { heading: '久站缓解', items: ['课间做踝泵和腿部伸展', '穿舒适的平底鞋，可备一双软底鞋', '回家后热敷或按摩小腿、肩颈'] },
            { heading: '需要就医的信号', items: ['声嘶持续超过 2 周', '咽喉疼痛明显或吞咽困难', '小腿肿胀、疼痛或静脉曲张加重'] },
          ],
          alternatives: [
            { title: '用扩音器减负', desc: '连堂课时用便携扩音器，减轻声带负担。', tips: [{ title: '准备扩音器', durationOrAmount: '课前', keyPoint: '检查电量，放在顺手位置' }] },
            { title: '坐姿授课穿插', desc: '部分环节改为坐姿讲解或学生讨论，减少连续站立。', tips: [{ title: '穿插互动', durationOrAmount: '10 分钟', keyPoint: '安排学生讨论或练习，自己坐下歇会儿' }] },
          ],
          metrics: { items: [{ label: '护嗓任务', value: '2 项' }, { label: '缓解久站', value: '2 项' }, { label: '核心目标', value: '护嗓 + 放松' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
          recordFields: { placeholder: '如：课间喝温水 2 次，课后拉伸 5 分钟' },
          userGoal: '老师嗓音与久站护理',
        },
      })];
    }

    if (occupationId === 'student') {
      return [
        mk('paper_search', {
          name: '论文查找', icon: 'note', color: '#4C8C7A', category: '学习检索',
          lookup: {
            keyword: '', placeholder: '输入研究关键词，如：大语言模型 教育应用',
            title: '论文检索入口（不填充假论文）',
            entries: [
              { name: '知网 CNKI', url: 'https://www.cnki.net/', desc: '中文期刊/学位论文（复制关键词到站内检索）' },
              { name: 'Google Scholar', url: 'https://scholar.google.com/scholar?q={q}', desc: '中英文学术搜索' },
              { name: 'arXiv', url: 'https://arxiv.org/search/?query={q}&searchtype=all', desc: '开放预印本，看最新进展' },
              { name: '万方数据', url: 'https://www.wanfangdata.com.cn/', desc: '中文学位论文/期刊' },
            ],
            disclaimer: '本地不会编造或填充论文；请通过上方官方入口检索，引用前核对原文与年份。',
          },
          plan: {
            conclusion: '先用关键词打开检索入口：定 3 个关键词 → 筛选 2~3 篇 → 读 1 篇摘要并记笔记',
            cardConclusion: '先用关键词打开检索入口：定 3 个关键词 → 筛选 2~3 篇 → 读 1 篇摘要并记笔记',
            cardReason: '先定关键词再检索，效率最高；所有文献以原文数据库为准，本地不虚构结果',
            reasons: ['选择了「学生」职业，已为你准备论文查找与文献记录流程', '本地只保存关键词、入口与笔记，不编造实时论文'],
            tasks: [
              { title: '确定 3 个检索关键词', desc: '写下研究主题 + 同义词/英文词，便于多入口检索', amountOrDuration: '5 分钟', tips: '如「大模型 教育应用 / LLM education」', alternatives: ['先问老师/同学要 1 个推荐关键词'] },
              { title: '打开检索入口筛选文献', desc: '用上方知网 / Google Scholar / arXiv 入口检索，看标题摘要筛选 2~3 篇', amountOrDuration: '15 分钟', tips: '优先近 3 年、高被引或综述', alternatives: ['只搜中文数据库，降低阅读压力'] },
              { title: '读 1 篇摘要并记笔记', desc: '记录研究问题、方法、结论各 1 句', amountOrDuration: '10 分钟', tips: '写到下方记录或文献笔记模块', alternatives: ['只读摘要和结论两部分'] },
              { title: '保存关键词与待读列表', desc: '把本次关键词保存到上方，待读文献记在记录区', amountOrDuration: '2 分钟', tips: '下次可以直接接着找', alternatives: ['截图收藏页面并标注日期'] },
            ],
            dailyTips: [
              { title: '确定关键词', durationOrAmount: '5 分钟', keyPoint: '主题词 + 英文词' },
              { title: '数据库检索筛选', durationOrAmount: '15 分钟', keyPoint: '官方入口检索，核对原文' },
              { title: '读 1 篇摘要记笔记', durationOrAmount: '10 分钟', keyPoint: '问题/方法/结论各一句' },
            ],
            safetyTips: [
              '本地不展示或编造实时论文数据，请打开官方数据库检索并核对原文',
              '引用数据与结论前阅读原文，注意论文年份、来源与撤稿信息',
              '论文查重与引用格式以学校/期刊要求为准',
            ],
            details: [
              { heading: '检索入口说明', items: ['知网 CNKI：中文期刊与学位论文（复制关键词到站内搜索）', 'Google Scholar：中英文综合学术搜索', 'arXiv：最新预印本，适合看前沿进展（需甄别未同行评审）', '万方数据：中文学位论文与期刊'] },
              { heading: '检索技巧', items: ['关键词组合：主题词 + 限定词（年份/方法/场景）', '先看综述和近 3 年高被引文章', '记录检索日期与关键词，方便复现'] },
              { heading: '阅读笔记模板', items: ['研究问题：____', '方法：____', '主要结论：____', '我的疑问：____'] },
            ],
            alternatives: [
              { title: '只读一篇综述', desc: '时间少就先找一篇综述，快速建立框架。', tips: [{ title: '搜综述', durationOrAmount: '10 分钟', keyPoint: '关键词 + 综述/Review' }] },
              { title: '先问老师/师兄师姐', desc: '请对方推荐 2 篇入门文献，再顺藤摸瓜。', tips: [{ title: '要推荐', durationOrAmount: '5 分钟', keyPoint: '记下推荐的作者与关键词' }] },
            ],
            metrics: { items: [{ label: '关键词', value: '3 个' }, { label: '今日阅读', value: '1 篇摘要' }, { label: '核验原则', value: '以官方数据库为准' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：关键词「大模型 教育」，筛选 5 篇，精读摘要 1 篇，笔记…' },
            userGoal: '学生论文查找',
          },
        }),
        mk('study_focus', {
          name: '学习专注', icon: 'fitness', color: '#6B57D6', category: '学习专注',
          plan: {
            conclusion: '今天先完成 1~2 个 25 分钟专注块：手机拿远、只做一件事',
            cardConclusion: '今天先完成 1~2 个 25 分钟专注块：手机拿远、只做一件事',
            cardReason: '一次只做一件事并配上短休息，注意力更容易保持',
            reasons: ['选择了「学生」职业，已为你准备学习专注流程', '25 分钟一个番茄钟，适合写作业、复习和读论文'],
            tasks: [
              { title: '清理桌面与手机', desc: '只留当前任务的书本/电脑，手机静音放远', amountOrDuration: '2 分钟', tips: '关掉消息弹窗', alternatives: ['把手机交给室友/放另一个房间'] },
              { title: '25 分钟专注块', desc: '只做一件事：写作业/复习/读论文', amountOrDuration: '25 分钟', tips: '卡住先记下，不立刻查手机', alternatives: ['先做 15 分钟迷你版'] },
              { title: '起身休息远眺', desc: '站起来走动、喝水、看远处 20 秒', amountOrDuration: '5 分钟', tips: '别用这 5 分钟刷短视频', alternatives: ['做一组肩颈拉伸'] },
              { title: '记录完成情况', desc: '写下专注块完成了什么、下一块做什么', amountOrDuration: '2 分钟', tips: '在下方记录区打卡', alternatives: ['口述总结给同学听'] },
            ],
            dailyTips: [
              { title: '清理桌面', durationOrAmount: '2 分钟', keyPoint: '手机静音放远' },
              { title: '25 分钟专注', durationOrAmount: '1 个番茄钟', keyPoint: '只做一件事' },
              { title: '休息远眺', durationOrAmount: '5 分钟', keyPoint: '起身活动，不刷短视频' },
            ],
            safetyTips: ['每 25 分钟起身活动、远眺 20 秒，保护眼睛和颈椎', '别熬夜硬撑，保证睡眠记忆才牢固', '遇到实在学不进去的挫败感，先休息再继续，别自责'],
            details: [
              { heading: '番茄钟流程', items: ['写下这一轮唯一目标', '专注 25 分钟，中途不切换任务', '休息 5 分钟', '每 4 轮休息 15~20 分钟'] },
              { heading: '专注环境', items: ['桌面只留当前资料', '手机静音放到够不到的地方', '固定图书馆/自习室座位更容易进入状态'] },
              { heading: '常见分心处理', items: ['脑子里冒出杂念先写在纸上', '想查资料先记下关键词，休息时再查', '困了先站起来喝水，别硬撑'] },
            ],
            alternatives: [
              { title: '15 分钟迷你专注', desc: '状态不好时先做一个 15 分钟迷你块。', tips: [{ title: '15 分钟起步', durationOrAmount: '15 分钟', keyPoint: '只做最简单的开头' }] },
              { title: '结伴学习', desc: '和同学一起自习，互相监督。', tips: [{ title: '约同学自习', durationOrAmount: '1 小时', keyPoint: '开始前约定手机放桌上不看' }] },
            ],
            metrics: { items: [{ label: '今日专注块', value: '1~2 个' }, { label: '每块时长', value: '25 分钟' }, { label: '休息', value: '5 分钟' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：完成 2 个 25 分钟专注块，写完高数作业…' },
            userGoal: '学生学习专注',
          },
        }),
        mk('exam_countdown', {
          name: '作业与考试倒计时', icon: 'note', color: '#C08A52', category: '学习计划',
          plan: {
            conclusion: '先列出近 7 天所有作业与考试截止日期，给最近的一项设倒计时',
            cardConclusion: '先列出近 7 天所有作业与考试截止日期，给最近的一项设倒计时',
            cardReason: '把截止日期摆在明面上并设提醒，才不会临时熬夜赶工',
            reasons: ['选择了「学生」职业，已为你准备作业/考试倒计时清单', '先看清所有截止日，再决定今天先做哪一项'],
            tasks: [
              { title: '列出近 7 天作业与考试', desc: '把所有作业、小测、考试的截止日期写下来', amountOrDuration: '10 分钟', tips: '以教务系统和老师通知为准', alternatives: ['只先记最急的 3 项'] },
              { title: '给最近截止的一项设倒计时', desc: '把最近一项拆成 3 个小步骤并设手机提醒', amountOrDuration: '10 分钟', tips: '提前 1 天留出缓冲', alternatives: ['先设一个截止前一天提醒'] },
              { title: '完成今天最紧急的作业', desc: '先做最近截止或今天到期的作业', amountOrDuration: '30 分钟', tips: '手机放远，专注完成', alternatives: ['先完成最容易拿分的一部分'] },
              { title: '整理考试倒计时与复习清单', desc: '列出每门考试还剩几天和复习重点', amountOrDuration: '5 分钟', tips: '复习重点按章节列 3 条即可', alternatives: ['只给最没底的一门列复习清单'] },
            ],
            dailyTips: [
              { title: '列截止日', durationOrAmount: '10 分钟', keyPoint: '近 7 天作业/考试' },
              { title: '设倒计时提醒', durationOrAmount: '10 分钟', keyPoint: '最近一项拆 3 步' },
              { title: '完成最紧急作业', durationOrAmount: '30 分钟', keyPoint: '手机放远' },
            ],
            safetyTips: ['截止时间、考试安排以教务系统和老师通知为准', '不要熬夜赶作业，留出检查和提交时间', '考试前准备好证件和考试用品，提前到场'],
            details: [
              { heading: '倒计时清单模板', items: ['事项名称｜截止时间｜剩余天数｜当前进度', '每项拆成 3 个小步骤', '截止前一天设为检查日'] },
              { heading: '复习安排', items: ['优先复习最没把握的科目/章节', '用错题和笔记而不是从头看书', '考前 1 天只回顾重点和错题'] },
            ],
            alternatives: [
              { title: '只做最急的三件事', desc: '时间紧就只列出最近 3 个截止日并逐个完成。', tips: [{ title: '抓最急的', durationOrAmount: '10 分钟', keyPoint: '只列 3 项并按截止时间排序' }] },
              { title: '和同学互相提醒', desc: '和同学分工整理截止日期，互相提醒。', tips: [{ title: '互相提醒', durationOrAmount: '5 分钟', keyPoint: '把清单发到学习小组' }] },
            ],
            metrics: { items: [{ label: '今日任务', value: '4 项' }, { label: '重点', value: '截止日 · 倒计时 · 复习' }, { label: '原则', value: '以官方通知为准' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：列出 5 个截止日，完成高数作业，周四小测还剩 3 天…' },
            userGoal: '学生作业与考试倒计时',
          },
        }),
      ];
    }

    if (occupationId === 'lawyer') {
      return [
        mk('case_todos', {
          name: '案件待办', icon: 'check', color: '#5C7A8A', category: '案件管理',
          plan: {
            conclusion: '今天先整理 1 个案件时间线 / 核对 1 个截止日 / 检查证据清单',
            cardConclusion: '今天先整理 1 个案件时间线 / 核对 1 个截止日 / 检查证据清单',
            cardReason: '案件管理最怕遗漏期限和证据，先抓三件最容易出问题的事',
            reasons: ['选择了「律师」职业，已按案件管理重点生成今日待办', '先整理时间线、期限与证据清单，降低遗漏风险'],
            tasks: [
              { title: '整理 1 个案件时间线', desc: '按日期列出关键事件、沟通记录与提交节点', amountOrDuration: '20 分钟', tips: '用时间线表格/清单记录，标出争议点', alternatives: ['先只整理最近 7 天的关键事件'] },
              { title: '核对 1 个截止日/期限', desc: '检查诉讼时效、举证期限、上诉期等关键节点', amountOrDuration: '10 分钟', tips: '以案卷和法院通知为准，拿不准及时与主办律师确认', alternatives: ['把所有期限抄到日历并设提醒'] },
              { title: '检查证据清单', desc: '核对证据是否齐全、原件/复印件、份数是否够', amountOrDuration: '15 分钟', tips: '列清单逐项打勾，缺项标红', alternatives: ['先核对与明日开庭/提交相关的证据'] },
              { title: '记录今日进展', desc: '在下方记录完成了什么、还有什么待核', amountOrDuration: '2 分钟', tips: '方便明天接着做', alternatives: ['写一条给团队的进度消息'] },
            ],
            dailyTips: [
              { title: '整理案件时间线', durationOrAmount: '20 分钟', keyPoint: '按日期列关键事件' },
              { title: '核对截止日', durationOrAmount: '10 分钟', keyPoint: '以案卷和法院通知为准' },
              { title: '检查证据清单', durationOrAmount: '15 分钟', keyPoint: '齐全/原件/份数逐项核对' },
            ],
            safetyTips: [
              '本工具仅用于个人事务管理，不构成正式法律意见，不替代律师专业判断',
              '所有期限、法条与程序要求请以案卷材料、法院通知和官方数据库为准',
              '注意保密：不要在公开网络或第三方工具上传当事人隐私和案卷原件',
            ],
            details: [
              { heading: '案件时间线模板', items: ['日期｜事件｜来源材料｜下一步', '标出争议焦点与对应证据', '同步更新到团队共享的案卷目录'] },
              { heading: '截止日核对要点', items: ['诉讼时效、举证期限、答辩期、上诉期', '开庭/提交材料时间与地点', '以法院书面通知和案卷为准，不确定的先向主办律师确认'] },
              { heading: '证据清单核对', items: ['证据名称、页数、原件/复印件', '证明目的', '提交份数（法院+对方当事人）', '电子证据是否已固定/备份'] },
            ],
            alternatives: [
              { title: '只抓一个案件', desc: '案件多时先挑最近有期限的一个，集中整理完。', tips: [{ title: '聚焦一个案件', durationOrAmount: '20 分钟', keyPoint: '先做最紧急的那一件' }] },
              { title: '先核对期限', desc: '时间很紧时优先把所有截止日核对一遍。', tips: [{ title: '期限优先', durationOrAmount: '15 分钟', keyPoint: '先排除错过期限的风险' }] },
            ],
            metrics: { items: [{ label: '今日案件任务', value: '3 项' }, { label: '重点', value: '时间线 · 期限 · 证据' }, { label: '边界', value: '不替代正式法律意见' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：整理了 XX 案时间线，核对了举证期限…' },
            userGoal: '律师案件待办',
          },
        }),
        mk('law_search', {
          name: '法规判例检索', icon: 'note', color: '#5C7A8A', category: '法律检索',
          lookup: {
            keyword: '', placeholder: '输入案由/法条关键词，如：民间借贷 利息',
            title: '法规与判例检索入口（不伪造法条编号与条文）',
            entries: [
              { name: '国家法律法规数据库', url: 'https://flk.npc.gov.cn/', desc: '官方法律、行政法规、地方性法规（复制关键词到站内检索）' },
              { name: '中国裁判文书网', url: 'https://wenshu.court.gov.cn/', desc: '公开裁判文书检索（复制关键词到站内检索）' },
              { name: '最高人民法院', url: 'https://www.court.gov.cn/', desc: '司法解释、指导性案例与权威发布' },
              { name: '中国法院网', url: 'https://www.chinacourt.org/', desc: '法院资讯与案例参考' },
            ],
            disclaimer: '本工具只提供检索入口与记录，不生成或猜测法条编号/现行条文，不替代正式法律意见；请以官方发布和现行有效版本为准。',
          },
          plan: {
            conclusion: '先定关键词 → 到官方数据库检索 → 核对现行有效性 → 记录要点与待核验点',
            cardConclusion: '先定关键词 → 到官方数据库检索 → 核对现行有效性 → 记录要点与待核验点',
            cardReason: '法律检索必须先保证来源官方、版本现行，再提炼要点；本地不编造法条和案例',
            reasons: ['选择了「律师」职业，已为你准备法规判例检索与记录流程', '不伪造具体法条编号与现行条文，所有内容以官方来源为准'],
            tasks: [
              { title: '提炼检索关键词', desc: '案由 + 争议焦点 + 关键事实要素', amountOrDuration: '5 分钟', tips: '把关键词填到上方并保存', alternatives: ['先用一个最核心的案由词检索'] },
              { title: '官方数据库检索', desc: '通过上方入口检索法律/司法解释/案例', amountOrDuration: '15 分钟', tips: '优先国家法律法规数据库、裁判文书网', alternatives: ['只检索司法解释和指导案例'] },
              { title: '核对现行有效性', desc: '确认是否现行有效、有无修订/废止、发布日期', amountOrDuration: '10 分钟', tips: '页面注明版本与生效日期再引用', alternatives: ['记录检索时间，之后再次核验'] },
              { title: '记录要点与待核验点', desc: '把检索结果、来源链接与疑问记到下方记录区', amountOrDuration: '5 分钟', tips: '区分已确认事实与待核验观点', alternatives: ['截图保存来源页面并标注日期'] },
            ],
            dailyTips: [
              { title: '提取关键词', durationOrAmount: '5 分钟', keyPoint: '案由 + 争议焦点' },
              { title: '官方入口检索', durationOrAmount: '15 分钟', keyPoint: '以官方数据库为准' },
              { title: '核对现行有效', durationOrAmount: '10 分钟', keyPoint: '版本、生效日期、修订情况' },
            ],
            safetyTips: [
              '本工具不提供正式法律意见，不替代执业律师对具体案件的专业判断',
              '本地绝不编造法条编号、现行条文或裁判结果；请通过官方数据库核对现行有效文本',
              '检索结果需与案卷材料和最新司法解释交叉核验；注意保护当事人隐私与保密义务',
            ],
            details: [
              { heading: '检索入口说明', items: ['国家法律法规数据库：查法律、行政法规、地方性法规现行文本', '中国裁判文书网：查公开裁判文书（注意是否公开及脱敏）', '最高人民法院：司法解释、指导性案例、权威发布', '中国法院网：法院资讯与案例参考'] },
              { heading: '检索步骤', items: ['提炼案由/争议焦点/关键事实', '官方数据库检索', '核对现行有效性与发布日期', '记录来源、检索日期与待核验点'] },
              { heading: '记录模板', items: ['检索关键词：____', '来源与链接：____', '现行有效性/版本：待核验', '可参考要点：____', '待与主办律师确认：____'] },
            ],
            alternatives: [
              { title: '只查现行法条', desc: '时间紧先确认最核心的一条现行规定。', tips: [{ title: '聚焦核心法条', durationOrAmount: '10 分钟', keyPoint: '先核对现行有效性' }] },
              { title: '先查类案思路', desc: '优先检索同一案由的公开裁判文书找争议焦点。', tips: [{ title: '类案检索', durationOrAmount: '15 分钟', keyPoint: '记录案号与裁判要点，以原文为准' }] },
            ],
            metrics: { items: [{ label: '检索步骤', value: '4 项' }, { label: '核验要求', value: '官方来源 · 现行有效' }, { label: '边界', value: '不替代正式法律意见' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：检索关键词「民间借贷 利息」，核对了现行司法解释，记录要点…' },
            userGoal: '律师法规判例检索',
          },
        }),
        mk('doc_checklist', {
          name: '文书清单', icon: 'note', color: '#8A7D6B', category: '文书管理',
          plan: {
            conclusion: '今天核对一份文书的要点：当事人信息、日期金额、诉求/逻辑与附件齐全',
            cardConclusion: '今天核对一份文书的要点：当事人信息、日期金额、诉求/逻辑与附件齐全',
            cardReason: '文书出错多在小细节：信息、日期、金额与附件，提交前逐项过一遍最稳妥',
            reasons: ['选择了「律师」职业，已为你生成文书核对清单', '逐项核对信息、期限与附件，减少低级错误'],
            tasks: [
              { title: '核对当事人信息', desc: '姓名/名称、身份证号/统一社会信用代码、地址与联系方式', amountOrDuration: '10 分钟', tips: '以证件/营业执照原件为准', alternatives: ['只核对与本次提交相关的当事人'] },
              { title: '核对日期与金额', desc: '起诉/答辩日期、履行期限、利息与金额计算', amountOrDuration: '10 分钟', tips: '金额大小写一致，计算过程留痕', alternatives: ['用表格列出金额计算过程'] },
              { title: '检查诉求/逻辑与格式', desc: '诉讼请求是否明确、事实与理由是否对应、格式是否符合要求', amountOrDuration: '15 分钟', tips: '对照法院要求检查格式与份数', alternatives: ['对照模板/以往同类文书逐项看'] },
              { title: '确认附件与签字盖章', desc: '证据目录、附件份数、签字盖章与提交期限', amountOrDuration: '5 分钟', tips: '列出清单逐项打勾', alternatives: ['请同事帮忙交叉复核'] },
            ],
            dailyTips: [
              { title: '当事人信息', durationOrAmount: '10 分钟', keyPoint: '以证件原件为准' },
              { title: '日期与金额', durationOrAmount: '10 分钟', keyPoint: '大小写一致，计算留痕' },
              { title: '诉求与附件', durationOrAmount: '15 分钟', keyPoint: '格式/份数/签字盖章逐项核对' },
            ],
            safetyTips: [
              '本清单仅作事务提醒，不构成正式法律意见；具体文书内容与程序要求请以法律法规和办案要求为准',
              '文书涉及当事人隐私与秘密，注意保密，勿在非安全环境上传或分享',
              '提交前建议由主办律师或同事交叉复核，避免遗漏关键事实和法律依据',
            ],
            details: [
              { heading: '通用核对清单', items: ['当事人身份信息与联系方式', '日期、期限与金额（大小写一致）', '诉讼请求/答辩意见是否明确', '事实与理由是否对应证据', '证据目录、附件份数与签字盖章', '提交法院/对方份数与提交方式'] },
              { heading: '常见低级错误', items: ['名字/日期/金额复制粘贴未改', '附件漏页或少份', '引用法条未核对现行有效版本', '未签名/未盖章/未写日期'] },
            ],
            alternatives: [
              { title: '只核对最容易错的 3 项', desc: '时间紧就只查当事人信息、日期金额、附件份数。', tips: [{ title: '三项必查', durationOrAmount: '10 分钟', keyPoint: '信息 · 金额 · 附件' }] },
              { title: '交叉复核', desc: '和同事互相检查对方的文书。', tips: [{ title: '同事互查', durationOrAmount: '15 分钟', keyPoint: '换一双眼睛更容易发现问题' }] },
            ],
            metrics: { items: [{ label: '核对项', value: '4 项' }, { label: '重点', value: '信息 · 金额 · 附件' }, { label: '原则', value: '提交前交叉复核' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：核对 XX 案答辩状，发现 1 处日期需修改…' },
            userGoal: '律师文书清单',
          },
        }),
      ];
    }

    if (occupationId === 'researcher') {
      return [
        mk('field_watch', {
          name: '领域动态', icon: 'sun', color: '#6B57D6', category: '科研动态',
          lookup: {
            keyword: '', placeholder: '输入研究关键词，如：大模型 推理 / 钙钛矿 稳定性',
            title: '领域检索入口（本地不假装实时，不虚构论文）',
            entries: [
              { name: 'arXiv', url: 'https://arxiv.org/search/?query={q}&searchtype=all', desc: '预印本最新进展（需甄别未同行评审）' },
              { name: 'Google Scholar', url: 'https://scholar.google.com/scholar?q={q}', desc: '综合学术搜索与引用追踪' },
              { name: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/?term={q}', desc: '生物医学文献' },
              { name: '知网 CNKI', url: 'https://www.cnki.net/', desc: '中文期刊与学位论文（复制关键词到站内检索）' },
            ],
            disclaimer: '本地不会虚构「最新论文」或假装实时更新；请通过上方入口检索并核对原文。更新实时内容需后续接入 API/RSS。',
          },
          plan: {
            conclusion: '今天读 1 篇摘要 + 记 3 条笔记 + 整理 1 个待验证问题',
            cardConclusion: '今天读 1 篇摘要 + 记 3 条笔记 + 整理 1 个待验证问题',
            cardReason: '领域动态靠稳定输入：每天少量检索与记录，比一次刷很多更有积累',
            reasons: ['选择了「科研工作者」职业，已为你准备领域动态跟进流程', '本地只提供检索计划、入口与记录，不编造实时论文数据'],
            tasks: [
              { title: '明确 1~3 个研究关键词', desc: '写下当前课题/方向的核心关键词与英文词', amountOrDuration: '5 分钟', tips: '保存到上方关键词，下次直接复用', alternatives: ['先用一个最核心的关键词'] },
              { title: '通过入口检索最新进展', desc: '用上方 arXiv/Scholar 等入口，按日期排序筛选近期文献', amountOrDuration: '10 分钟', tips: '看标题+摘要，挑 1 篇最相关的', alternatives: ['只看综述或高被引'] },
              { title: '读 1 篇摘要并记 3 条笔记', desc: '研究问题、方法、结论/局限各记一句', amountOrDuration: '15 分钟', tips: '写到下方记录或文献笔记，标记待核验', alternatives: ['只读摘要和结论'] },
              { title: '整理 1 个待验证问题', desc: '把阅读中产生的疑问写成可验证的小问题', amountOrDuration: '5 分钟', tips: '越具体越好，下一步可以查什么', alternatives: ['记下 1 个不懂的术语，之后查清'] },
            ],
            dailyTips: [
              { title: '定研究关键词', durationOrAmount: '5 分钟', keyPoint: '保存英文/中文关键词' },
              { title: '入口检索筛选', durationOrAmount: '10 分钟', keyPoint: '官方入口检索并核对原文' },
              { title: '读摘要记 3 条笔记', durationOrAmount: '15 分钟', keyPoint: '问题 / 方法 / 结论或局限' },
            ],
            safetyTips: [
              '本地不虚构实时论文、影响因子或引用数据；检索结果以官方数据库和论文原文为准',
              '预印本未经同行评审，引用前核对原文与发表状态',
              '注意文献版权与数据合规，实验安全与伦理要求以所在机构规定为准',
            ],
            details: [
              { heading: '检索入口说明', items: ['arXiv：预印本，更新快，注意未同行评审', 'Google Scholar：综合搜索，关注引用与版本', 'PubMed：生物医学文献', '知网：中文文献（复制关键词到站内检索）'] },
              { heading: '每日跟进节奏', items: ['每天固定 15~20 分钟看领域动态', '关键词分核心词/扩展词，定期调整', '读到的内容记入文献笔记，标出待验证问题'] },
              { heading: '笔记模板', items: ['标题/作者/年份/来源：____', '研究问题：____', '方法：____', '结论与局限：____', '待验证问题：____'] },
            ],
            alternatives: [
              { title: '只看一篇综述', desc: '时间少就找一篇近期综述快速了解全貌。', tips: [{ title: '搜综述', durationOrAmount: '10 分钟', keyPoint: '关键词 + review / 综述' }] },
              { title: '只记录一个问题', desc: '不想读长文就只找 1 个待验证问题并记下。', tips: [{ title: '提出一个问题', durationOrAmount: '5 分钟', keyPoint: '写成一句可验证的假设' }] },
            ],
            metrics: { items: [{ label: '今日阅读', value: '1 篇摘要' }, { label: '笔记', value: '3 条' }, { label: '待验证问题', value: '1 个' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：关键词「LLM reasoning」，读了 1 篇摘要，笔记 3 条，待验证问题…' },
            userGoal: '科研领域动态',
          },
        }),
        mk('lit_notes', {
          name: '文献笔记', icon: 'note', color: '#4C8C7A', category: '科研记录',
          plan: {
            conclusion: '今天把读过的一篇文献整理成 4 行笔记：问题 / 方法 / 结论 / 我的疑问',
            cardConclusion: '今天把读过的一篇文献整理成 4 行笔记：问题 / 方法 / 结论 / 我的疑问',
            cardReason: '用自己的话写下来，才能真正变成自己的东西，也方便写作时引用',
            reasons: ['选择了「科研工作者」职业，已为你准备文献笔记流程', '四行笔记模板足够轻，能坚持记录和回顾'],
            tasks: [
              { title: '选一篇待读文献', desc: '从待读列表或检索结果中挑 1 篇', amountOrDuration: '2 分钟', tips: '优先与当前课题最相关的', alternatives: ['先从摘要开始读'] },
              { title: '写研究问题与方法', desc: '用 1~2 句话概括它要解决什么、怎么做', amountOrDuration: '10 分钟', tips: '不用照抄，用自己的话', alternatives: ['只摘录原文关键句并标注页码'] },
              { title: '写结论、局限与疑问', desc: '主要结论、可能的局限、我想进一步验证的问题', amountOrDuration: '10 分钟', tips: '区分作者结论与自己的猜测', alternatives: ['只写 1 条结论 + 1 个疑问'] },
              { title: '标注来源与日期', desc: '记下标题/作者/年份/链接和阅读日期', amountOrDuration: '2 分钟', tips: '方便以后核对原文', alternatives: ['截图保存首页并命名'] },
            ],
            dailyTips: [
              { title: '选一篇文献', durationOrAmount: '2 分钟', keyPoint: '从待读里挑最相关的' },
              { title: '问题 + 方法', durationOrAmount: '10 分钟', keyPoint: '用自己的话写' },
              { title: '结论 + 疑问', durationOrAmount: '10 分钟', keyPoint: '区分原文结论与个人猜测' },
            ],
            safetyTips: ['引用前核对论文原文、年份与发表状态，不引用未读全文的数据', '记录时注意数据保密与版权，不随意外传未发表内容', 'AI 生成的摘要需人工核验，不能直接作为引用依据'],
            details: [
              { heading: '四行笔记模板', items: ['研究问题：____', '方法：____', '主要结论与局限：____', '我的疑问/待验证：____', '来源与阅读日期：____'] },
              { heading: '整理建议', items: ['按主题或项目给笔记加标签', '每周回顾一次待验证问题', '写作时把相关笔记汇总到提纲下'] },
            ],
            alternatives: [
              { title: '只记摘要卡', desc: '时间少只写 3 句摘要卡：问题、方法、结论。', tips: [{ title: '三句摘要', durationOrAmount: '8 分钟', keyPoint: '只写最关键的三句' }] },
              { title: '语音口述笔记', desc: '读完直接语音转文字，再稍微整理。', tips: [{ title: '口述 2 分钟', durationOrAmount: '2 分钟', keyPoint: '录下自己的理解，再改成文字' }] },
            ],
            metrics: { items: [{ label: '今日笔记', value: '1 篇' }, { label: '笔记字段', value: '问题/方法/结论/疑问' }, { label: '核验', value: '引用前核对原文' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：读完《XXX》，问题… 方法… 结论… 我的疑问…' },
            userGoal: '科研文献笔记',
          },
        }),
        mk('focus_block', {
          name: '科研专注块', icon: 'fitness', color: '#6B57D6', category: '科研专注',
          plan: {
            conclusion: '今天安排 1 个 45~90 分钟专注块：只推进实验/计算/写作中的一件',
            cardConclusion: '今天安排 1 个 45~90 分钟专注块：只推进实验/计算/写作中的一件',
            cardReason: '科研进展来自连续的深度时间，先定一个明确产出再去坐',
            reasons: ['选择了「科研工作者」职业，已为你准备专注块流程', '一次只推进一件实验/写作任务，减少切换成本'],
            tasks: [
              { title: '写下本轮唯一产出', desc: '如：跑完一组对比实验 / 写完方法部分 300 字 / 改完图 1', amountOrDuration: '5 分钟', tips: '越具体越好，完成后可验证', alternatives: ['只定一个 25 分钟的小目标'] },
              { title: '关闭干扰开始专注', desc: '消息静音、关掉无关网页，开始 45 分钟专注块', amountOrDuration: '45 分钟', tips: '中途卡住先记下，不回消息', alternatives: ['用 25 分钟番茄钟'] },
              { title: '短暂休息与记录', desc: '起身活动，写下本轮卡点与下一步', amountOrDuration: '10 分钟', tips: '记录到下方，方便下次接着做', alternatives: ['只记一句下一步'] },
            ],
            dailyTips: [
              { title: '定唯一产出', durationOrAmount: '5 分钟', keyPoint: '可验证的小成果' },
              { title: '45 分钟专注块', durationOrAmount: '45 分钟', keyPoint: '关消息，只做这一件' },
              { title: '休息 + 记录卡点', durationOrAmount: '10 分钟', keyPoint: '写下下一步' },
            ],
            safetyTips: ['实验操作遵守实验室安全规范与伦理要求，不单独进行危险操作', '久坐每 45 分钟起身活动，保护颈椎与眼睛', '数据和代码定期备份，重要结果保留原始记录'],
            details: [
              { heading: '专注块建议', items: ['开始前把手机静音放远', '把任务拆成可验证的小产出', '卡住超过 10 分钟先记下，休息后再处理'] },
              { heading: '科研时间管理', items: ['实验、写作、读文献分块安排', '每周固定回顾进度和待验证问题', '给思考和失败留出时间'] },
            ],
            alternatives: [
              { title: '25 分钟迷你块', desc: '状态不好时先用 25 分钟开始。', tips: [{ title: '25 分钟起步', durationOrAmount: '25 分钟', keyPoint: '只完成一个小步骤' }] },
              { title: '先整理数据/图', desc: '不想做难的任务时，先整理数据或画一张图。', tips: [{ title: '整理结果', durationOrAmount: '30 分钟', keyPoint: '把已有结果整理清楚也是进展' }] },
            ],
            metrics: { items: [{ label: '今日专注块', value: '1 个' }, { label: '建议时长', value: '45~90 分钟' }, { label: '产出', value: '1 个可验证结果' }], dailyTarget: 3, unit: '项任务', track: 'tasks' },
            recordFields: { placeholder: '如：完成 1 个 45 分钟专注块，写完方法部分 300 字…' },
            userGoal: '科研专注块',
          },
        }),
      ];
    }

    if (occupationId === 'office') {
      return [mk('desk_health', {
        name: '久坐健康提醒', icon: 'heart', color: '#0E7490', category: '职业健康',
        plan: {
          conclusion: '今天每坐 45 分钟起身 2 分钟：倒水、走动、远眺，下班前拉伸一下',
          cardConclusion: '今天每坐 45 分钟起身 2 分钟：倒水、走动、远眺，下班前拉伸一下',
          cardReason: '久坐是上班族最常见的健康隐患，规律打断久坐比周末猛运动更有效',
          reasons: ['选择了「上班族」职业，已为你生成久坐健康提醒', '把起身和远眺拆进工作节奏，不额外占时间'],
          tasks: [
            { title: '每 45 分钟起身活动', desc: '站起来走动 2 分钟，接杯水或去个洗手间', amountOrDuration: '每 45 分钟 · 2 分钟', tips: '设个闹钟提醒自己', alternatives: ['每小时至少站起来一次'] },
            { title: '远眺护眼 20 秒', desc: '看 6 米外的东西 20 秒，有意识多眨眼', amountOrDuration: '每 2 小时 · 20 秒', tips: '顺便活动一下脖子和肩膀', alternatives: ['看窗外或起身接水时顺便远眺'] },
            { title: '调整坐姿', desc: '屏幕上沿与眼睛平齐、双脚平放、腰背有支撑', amountOrDuration: '1 分钟检查', tips: '椅子坐满，腰后垫个小靠枕', alternatives: ['用几本书垫高笔记本电脑'] },
            { title: '下班前拉伸', desc: '扩胸、收下巴、肩颈和小腿拉伸各 20 秒', amountOrDuration: '5 分钟', tips: '下班前顺手做完', alternatives: ['回家后拉伸 5 分钟'] },
          ],
          dailyTips: [
            { title: '每 45 分钟起身', durationOrAmount: '2 分钟', keyPoint: '倒水、走动一下' },
            { title: '远眺 20 秒', durationOrAmount: '每 2 小时', keyPoint: '有意识多眨眼' },
            { title: '下班前拉伸', durationOrAmount: '5 分钟', keyPoint: '扩胸、收下巴、肩颈' },
          ],
          safetyTips: ['久坐后出现单侧腿肿痛、胸闷气短等要及时就医', '颈肩疼痛向手臂放射或手指发麻，别只当劳损，去骨科/康复科看看', '拉伸动作以不引起疼痛为度，不要猛掰脖子', '久坐无法完全靠运动抵消，规律起身比周末猛练更关键'],
          details: [
            { heading: '工位 3 个调整', items: ['屏幕上沿与眼睛平齐，距离约一臂', '双脚平放地面，椅子坐满，腰后有支撑', '前臂自然放在桌面，肩膀放松不耸'] },
            { heading: '工间微运动', items: ['每 45 分钟起身走动 2 分钟', '远眺 20 秒并眨眼', '扩胸、收下巴、肩绕环各 10 次'] },
          ],
          alternatives: [
            { title: '用起身接水当提醒', desc: '不设闹钟，改成每次喝完水就去接一杯。', tips: [{ title: '小杯喝水', durationOrAmount: '每小时 1 杯', keyPoint: '水杯换小杯，增加起身次数' }] },
            { title: '工间操 3 分钟', desc: '和同事一起做一段工间操或拉伸。', tips: [{ title: '工间操', durationOrAmount: '3 分钟', keyPoint: '肩颈、腰部、腿部各活动一下' }] },
          ],
          metrics: { items: [{ label: '今日提醒', value: '4 项' }, { label: '起身频率', value: '每 45 分钟' }, { label: '拉伸', value: '下班前 5 分钟' }], dailyTarget: 4, unit: '项任务', track: 'tasks' },
          recordFields: { placeholder: '如：起身活动 5 次，下班前拉伸 5 分钟…' },
          userGoal: '上班族久坐健康',
        },
      })];
    }

    if (occupationId === 'freelance') {
      return [mk('freelance_focus', {
        name: '专注块', icon: 'fitness', color: '#8A6BA8', category: '自由职业',
        plan: {
          conclusion: '今天先定一件最重要的事，然后用 1~2 个 45 分钟专注块推进它',
          cardConclusion: '今天先定一件最重要的事，然后用 1~2 个 45 分钟专注块推进它',
          cardReason: '自由职业没有外部日程约束，主动设专注块才能保证产出',
          reasons: ['选择了「自由职业」职业，已为你生成专注块流程', '先定一件最重要的事，比同时铺开多件事更高效'],
          tasks: [
            { title: '定今天唯一最重要的事', desc: '写下一件完成后今天就算成功的事', amountOrDuration: '5 分钟', tips: '越具体越好', alternatives: ['从待办里挑一件最紧急的'] },
            { title: '45 分钟深度工作块', desc: '消息静音、关闭无关网页，只做这一件事', amountOrDuration: '45 分钟', tips: '中途想法先记下，不切换', alternatives: ['先用 25 分钟番茄钟起步'] },
            { title: '休息与收尾记录', desc: '起身活动，记录进度与下一步', amountOrDuration: '10 分钟', tips: '写下明天从哪继续', alternatives: ['只记一句下一步'] },
          ],
          dailyTips: [
            { title: '定唯一要事', durationOrAmount: '5 分钟', keyPoint: '完成后今天就算成功' },
            { title: '45 分钟深度块', durationOrAmount: '1~2 个', keyPoint: '静音，只做这一件' },
            { title: '收尾记录', durationOrAmount: '10 分钟', keyPoint: '写下进度和下一步' },
          ],
          safetyTips: ['久坐每 45 分钟起身活动，保护颈椎和眼睛', '工作和休息划清界限，避免全天都在“半工作”', '收入不稳定时注意留应急金，量入为出'],
          details: [
            { heading: '自由职业节奏', items: ['上午安排最重要的深度工作块', '消息和杂事集中到固定时间处理', '下班前 10 分钟做收尾和明日计划'] },
            { heading: '防拖延', items: ['把任务拆到 25 分钟能开始的第一步', '固定工作地点和开始时间', '找个同伴互相打卡'] },
          ],
          alternatives: [
            { title: '25 分钟起步', desc: '状态不好时先做一个 25 分钟番茄钟。', tips: [{ title: '番茄钟', durationOrAmount: '25 分钟', keyPoint: '只做第一步' }] },
            { title: '换到咖啡馆/自习室', desc: '在家容易分心就换个环境工作。', tips: [{ title: '换环境', durationOrAmount: '半天', keyPoint: '带好耳机和充电器' }] },
          ],
          metrics: { items: [{ label: '今日专注块', value: '1~2 个' }, { label: '时长', value: '45 分钟/块' }, { label: '原则', value: '先定一件最重要的事' }], dailyTarget: 3, unit: '项任务', track: 'tasks' },
          recordFields: { placeholder: '如：完成 1 个 45 分钟专注块，交付了设计稿初稿…' },
          userGoal: '自由职业专注块',
        },
      })];
    }
    return [];
  }

  function buildOccupationPresetModules(occupationId) {
    const base = buildOccupationPresetModulesBase(occupationId) || [];
    const specs = OCCUPATION_MODULE_SPECS[occupationId] || [];
    base.forEach(m => {
      const sp = specs.find(x => x.moduleId === m.presetId);
      if (sp) {
        m.inputFields = sp.inputFields || [];
        m.moduleInputs = m.moduleInputs || {};
        m.subtitle = sp.subtitle || '';
        m.name = sp.title || m.name;
        m.icon = sp.icon || m.icon;
        m.color = sp.color || m.color;
        if (m.plan) { m.plan.name = sp.title || m.plan.name; m.plan.title = sp.title || m.plan.title; m.plan.subtitle = sp.subtitle || m.plan.subtitle; }
      }
      m.presetVersion = 2;
    });
    specs.forEach(sp => {
      if (!base.some(m => m.presetId === sp.moduleId)) {
        base.push(buildOccupationSpecModule(occupationId, sp, {}));
      }
    });
    return base;
  }

  /* ==========================================================================
     DemandPlanEngine：上下文感知 → 意图解析 → 硬规则校验 → 方案生成 → 反馈微调 → 缓存/每日微调
     纯前端无 SQLite：PlanCache 使用浏览器本地持久层（localStorage），失败自动降级内存；
     任何异常都不向界面抛出原始错误。
     ========================================================================== */
  const PLAN_CACHE_KEY = 'wisdom_plan_cache_v1';
  let _planMemCache = {};
  function _planCacheLoad() {
    try {
      const raw = localStorage.getItem(PLAN_CACHE_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        if (o && typeof o === 'object') { _planMemCache = o; return o; }
      }
    } catch (_) { /* 存储不可用或损坏 → 使用内存降级 */ }
    return _planMemCache || {};
  }
  function _planCacheSave(db) {
    _planMemCache = db || {};
    try { localStorage.setItem(PLAN_CACHE_KEY, JSON.stringify(_planMemCache)); } catch (_) { /* 配额/隐私模式：保留内存 */ }
  }
  const PlanCache = {
    get(key) {
      try { const db = _planCacheLoad(); return db[key] ? JSON.parse(JSON.stringify(db[key])) : null; } catch (_) { return null; }
    },
    set(key, entry) {
      try {
        const db = _planCacheLoad();
        const e = Object.assign({}, entry, { key, updatedAt: new Date().toISOString() });
        db[key] = e; _planCacheSave(db); return e;
      } catch (_) { return entry; }
    },
    remove(key) { try { const db = _planCacheLoad(); delete db[key]; _planCacheSave(db); } catch (_) {} },
    list() { try { return Object.values(_planCacheLoad()); } catch (_) { return []; } },
    clear() { try { _planMemCache = {}; localStorage.removeItem(PLAN_CACHE_KEY); } catch (_) {} },
    status() { try { localStorage.getItem(PLAN_CACHE_KEY); return 'localStorage'; } catch (_) { return 'memory'; } },
  };

  function _safeJSONClone(o) { try { return JSON.parse(JSON.stringify(o)); } catch (_) { return Object.assign({}, o); } }

  /* ---------- 1. ContextResolver：跨模块状态 ---------- */
  function ContextResolver(state) {
    const s = state || {};
    const today = todayKey();
    const now = new Date();
    const safe = (o) => (o && typeof o === 'object') ? o : {};
    const sleepLogs = safe(s.sleep && s.sleep.logs);
    let sleepLog = sleepLogs[today] || null;
    if (!sleepLog) {
      const keys = Object.keys(sleepLogs).sort();
      for (let i = keys.length - 1; i >= 0; i--) { if (sleepLogs[keys[i]]) { sleepLog = sleepLogs[keys[i]]; break; } }
    }
    const sleepHours = (sleepLog && typeof sleepLog.hours === 'number') ? sleepLog.hours : null;
    const sleepLow = sleepHours != null && sleepHours < 6;
    const mood = String((s.moods && s.moods[today]) || '');
    const sleepy = sleepLow || mood === 'sleepy';

    const periodState = safe(s.period);
    let cycleDay = null;
    if (periodState.lastStartDate) {
      try {
        const rawDay = cycleDayOn(periodState, now);
        if (rawDay != null) cycleDay = rawDay;
        else {
          const [sy, sm, sd] = periodState.lastStartDate.split('-').map(Number);
          const start = new Date(sy, sm - 1, sd);
          const td = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          const diff = Math.floor((td - start) / 86400000);
          const len = periodState.cycleLength || 28;
          if (diff >= 0) cycleDay = ((diff % len) + len) % len + 1;
        }
      } catch (_) { cycleDay = null; }
    }
    const pain = Math.max(0, Math.min(10, Number(periodState.painToday != null ? periodState.painToday : (periodState.pain || 0)) || 0));
    const periodEarly = cycleDay != null && cycleDay <= 2;
    const periodActive = cycleDay != null && cycleDay <= 5;
    const periodSevere = periodEarly || pain >= 6 || (periodActive && pain >= 6);

    const mealPrefs = safe(s.meals && s.meals.prefs);
    const allergies = Array.isArray(mealPrefs.allergies) ? mealPrefs.allergies.slice() : [];
    const lactose = isLactoseFree(allergies) || /乳糖不耐/.test(String(mealPrefs.note || ''));

    const weather = safe(s.weather);
    const rainy = /雨|雪|雷/.test(String(weather.condition || '')) || Number(weather.precip || 0) >= 50;
    const temperature = Number(weather.temperature != null ? weather.temperature : 20);
    const cold = temperature <= 12;
    const cool = temperature < 18;

    const fitLogs = safe(s.fitness && s.fitness.logs);
    const todayFit = fitLogs[today] || null;
    const sportsLogs = safe(s.sports && s.sports.logs);
    const workoutDone = !!(todayFit && todayFit.done) || !!(sportsLogs[today] && sportsLogs[today].activity);
    const yFit = fitLogs[addDaysKey(-1)] || null;
    const highIntensityYesterday = !!(yFit && yFit.done && /高/.test(String(yFit.intensity || '')));
    const todayHighIntensity = !!(todayFit && todayFit.done && /高/.test(String(todayFit.intensity || '')));

    let cTotal = 0, cDone = 0;
    for (let i = 1; i <= 7; i++) {
      const dk = addDaysKey(-i);
      const lg = fitLogs[dk];
      if (lg) { cTotal++; if (lg.done) cDone++; }
    }
    const recentCompletionRate = cTotal ? Math.round((cDone / cTotal) * 100) / 100 : null;

    const occupationId = s.occupationId || 'office';
    const occPreset = getOccupationPreset(occupationId);
    const feedbackHistory = Array.isArray(s.feedbackHistory) ? s.feedbackHistory.slice(-30) : [];
    const feedbackTexts = (module) => feedbackHistory
      .filter(f => f && (!module || f.module === module || f.module === 'global'))
      .map(f => String(f.text || ''));

    return {
      state: s, today, now, hour: now.getHours(), weekday: now.getDay() === 0 ? 7 : now.getDay(),
      occupationId, occupationName: occPreset ? occPreset.name : '上班族',
      sleepHours, sleepLow, sleepy, mood,
      cycleDay, pain, periodEarly, periodActive, periodSevere,
      allergies, lactose,
      temperature, rainy, cold, cool, weatherSummary: `${temperature}°C ${weather.condition || ''}`.trim(),
      workoutDone, highIntensityYesterday, todayHighIntensity, recentCompletionRate,
      feedbackHistory, feedback: feedbackTexts,
      mealGoal: mealPrefs.goal || 'maintain', mealMinutes: mealPrefs.minutes || 30, mealPeople: mealPrefs.people || 1,
    };
  }

  /* ---------- 2. IntentParser：自然语言 + 表单 + 快捷选项 → 结构化参数 ---------- */
  const ING_VOCAB = ['西红柿', '番茄', '鸡蛋', '鸡胸肉', '鸡胸', '西兰花', '胡萝卜', '土豆', '青椒', '黄瓜', '白菜', '菠菜', '豆腐', '牛肉', '猪肉', '瘦肉', '虾', '鲈鱼', '带鱼', '鱼', '茄子', '冬瓜', '木耳', '豆芽', '芹菜', '韭菜', '洋葱', '菜花', '菜花', '莲藕', '西葫芦', '苦瓜', '丝瓜', '香菇', '金针菇', '生菜', '油麦菜', '空心菜', '燕麦', '牛奶', '面包', '吐司', '米饭', '面条', '荞麦面', '粉丝', '紫菜', '海带', '排骨', '鸡翅', '鸡腿', '火腿', '培根', '玉米', '红薯', '山药', '南瓜', '花生', '腰果', '杏仁', '酸奶', '奶酪'];

  function extractIngredientsFromText(text, baseIngredients) {
    const found = [];
    const push = (w) => {
      let norm = String(w || '').trim();
      if (!norm) return;
      if (norm === '番茄') norm = '西红柿';
      if (norm === '鸡胸') norm = '鸡胸肉';
      if (norm === '鱼') norm = '鱼';
      if (!found.includes(norm)) found.push(norm);
    };
    const baseRaw = String(baseIngredients || '').split(/[,，、;；\s]+/).filter(Boolean);
    baseRaw.forEach(push);
    let rest = String(text || '');
    const sorted = ING_VOCAB.slice().sort((a, b) => b.length - a.length);
    // 先处理“鸡蛋西红柿”这类连写
    sorted.forEach(w => {
      if (rest.includes(w)) {
        push(w);
        rest = rest.split(w).join(' ');
      }
    });
    return found;
  }

  function _extractMinutes(text, fields, dflt) {
    const m = String(text || '').match(/(\d{1,3})\s*(分钟|min)/i);
    if (m) return Math.max(3, Math.min(180, parseInt(m[1], 10)));
    const f = fields && fields.minutes;
    if (f !== undefined && f !== null && String(f).trim() !== '' && !Number.isNaN(parseInt(f, 10))) return Math.max(3, Math.min(180, parseInt(f, 10)));
    return dflt;
  }

  function IntentParser(module, text, fields, state, ctx) {
    const raw = String(text || '').trim();
    const f = fields || {};
    const t = raw;
    const cx = ctx || ContextResolver(state || {});
    const out = { module, raw, inferred: [], defaults: [], source: Object.keys(f).length ? '表单+自然语言' : '自然语言', notes: [] };

    if (module === 'lesson' || module === 'prepare_lesson') {
      const li = parseLessonInputs(raw, f);
      out.grade = li.grade; out.subject = li.subject; out.topic = li.topic;
      out.minutes = parseInt(li.minutes, 10); out.method = li.method; out.level = li.level;
      out.notes = li.notes || [];
      out.defaults = out.notes.slice();
      out.inferred = [`学段「${li.grade}」`, `学科「${li.subject}」`, `课题「${li.topic}」`, `时长 ${li.minutes} 分钟`, `方式 ${li.method}`];
      out.lessonInputs = { grade: li.grade, subject: li.subject, topic: li.topic, minutes: li.minutes, method: li.method, level: li.level };
      return out;
    }

    if (module === 'fitness') {
      const dfltMin = 15;
      out.minutes = _extractMinutes(t, f, dfltMin);
      const hasMin = /(\d{1,3})\s*(分钟|min)/i.test(t) || (f.minutes && String(f.minutes).trim() !== '');
      let goal = /增肌|力量|长肌肉|壮|练胸|练背/.test(t) ? 'muscle'
        : /减脂|减肥|瘦|燃脂|暴汗|出汗|体脂/.test(t) ? 'fatLoss'
        : 'shape';
      if (f.goal && !/增肌|减脂|瘦|燃脂|塑形|力量/.test(t)) goal = f.goal;
      let focus = 'full';
      if (/肚|腹|核心|腰|马甲线|小肚子|小腹/.test(t)) focus = 'core';
      else if (/腿|臀|下肢|翘臀/.test(t)) focus = 'legs';
      else if (/胸|俯卧撑/.test(t)) focus = 'chest';
      else if (/背|划船|引体/.test(t)) focus = 'back';
      else if (/肩|手臂|臂|拜拜肉|推举|弯举/.test(t)) focus = 'arms';
      else if (/放松|拉伸|舒缓|恢复|轻柔|不累|瑜伽/.test(t)) focus = 'recovery';
      else if (f.focus) focus = f.focus;
      const aimedBelly = /瘦肚子|减肚子|小肚子|肚子|腹|马甲线|腰/.test(t);
      if (aimedBelly && goal === 'shape') goal = 'fatLoss';
      let level = /有基础|进阶|老手|经常练|练过/.test(t) ? 'trained' : 'beginner';
      if (f.level && !/新手|零基础|进阶|老手/.test(t)) level = f.level;
      let equipment = 'none';
      if (/哑铃/.test(t)) equipment = 'dumbbell';
      else if (/弹力带/.test(t)) equipment = 'band';
      else if (/椅子|凳/.test(t)) equipment = 'chair';
      else if (/墙/.test(t)) equipment = 'wall';
      else if (f.equipment && !/无器械|徒手|没器械/.test(t)) equipment = f.equipment;
      let quiet = /宿舍|不吵|静音|低噪|楼上|夜里|晚上练/.test(t) || /只要室内|室内|不想出门/.test(t) || !!f.quiet;
      let feel = /太累|好累|疲惫|累了|没力气|不想动|很困|没睡好|没精神/.test(t) ? 'tired'
        : /酸痛|酸胀/.test(t) ? 'sore'
        : (f.feel || 'normal');
      const periodHint = /生理期|经期|月经|大姨妈|痛经/.test(t);
      const painMatch = t.match(/(?:痛经|疼痛)\s*(\d{1,2})\s*分?/);
      const pain = painMatch ? parseInt(painMatch[1], 10) : (periodHint ? Math.max(cx.pain || 0, 6) : (cx.pain || 0));
      const jointCare = /膝盖|膝痛|腰疼|腰痛|腰不舒服|手腕|旧伤|关节痛/.test(t);
      const fb = cx.feedback('fitness');
      if (fb.some(x => /太累|好累|疲惫/.test(x)) && !/太简单|加量|猛一点/.test(t)) feel = 'tired';
      if (fb.some(x => /太难|做不到/.test(x))) level = 'beginner';
      if (fb.some(x => /没器械|无器械|徒手/.test(x)) && !/哑铃|弹力带/.test(t)) equipment = 'none';
      const ctxForcesGentle = periodHint || cx.periodEarly || cx.periodSevere || cx.sleepLow || cx.highIntensityYesterday;
      let gentle = feel === 'tired' || feel === 'sore' || jointCare || ctxForcesGentle || /舒缓|拉伸|放松|轻柔|不累/.test(t);
      const reasons = [];
      if (periodHint || cx.periodEarly || cx.periodSevere) reasons.push(`生理期第 ${cx.cycleDay || (periodHint ? 1 : '?')} 天${pain >= 6 ? ' · 痛经 ' + pain + '/10' : ''} → 垫上舒缓、RPE≤4、无跳跃`);
      else if (cx.sleepLow) reasons.push(`昨晚仅睡 ${cx.sleepHours}h → 自动降为舒缓/拉伸，不安排高强度`);
      else if (cx.highIntensityYesterday) reasons.push('昨天做过高强度训练 → 今天不堆高强度，安排恢复');
      else if (feel === 'tired') reasons.push('按你的状态：今天太累 → 换舒缓恢复版');
      else if (jointCare) reasons.push('有腰/膝/腕不适 → 避开冲击与高风险动作，换低冲击版本');
      out.goal = goal; out.focus = focus; out.aimedBelly = aimedBelly; out.level = level; out.equipment = equipment;
      out.quiet = quiet; out.indoor = /只要室内|室内|不想出门/.test(t); out.feel = feel; out.gentle = !!gentle;
      out.periodHint = periodHint; out.pain = pain; out.jointCare = jointCare; out.contextNotes = reasons;
      out.variant = Number(f.variant || 0);
      if (!hasMin) out.defaults.push(`未填写时长，已按 ${out.minutes} 分钟默认`);
      if (!/新手|零基础|有基础|进阶|老手/.test(t) && !f.level) out.defaults.push('未指定水平，已按新手友好默认');
      if (!/哑铃|弹力带|椅子|墙|无器械|徒手|没器械/.test(t) && !f.equipment) out.defaults.push('未指定器械，已按无器械默认');
      const goalLabel = goal === 'muscle' ? '增肌' : goal === 'fatLoss' ? '减脂' : '塑形';
      const focusLabel = (FITNESS_FOCUSES.find(x => x.key === focus) || {}).label || '全身';
      const eqLabel = (FITNESS_EQUIPMENTS.find(x => x.key === equipment) || {}).label || '无器械';
      out.inferred = [`目标：${goalLabel}`, `重点：${focusLabel}`, `时长 ${out.minutes} 分钟`, out.gentle ? '舒缓恢复模式' : (level === 'beginner' ? '新手友好' : '有基础'), eqLabel];
      return out;
    }

    if (module === 'meals') {
      out.minutes = _extractMinutes(t, f, 20);
      const hasMin = /(\d{1,3})\s*(分钟|min)/i.test(t) || (f.minutes && String(f.minutes).trim() !== '');
      out.goal = /增肌|高蛋白|长肌肉/.test(t) ? 'muscle' : /减脂|减肥|瘦|低卡|控制热量|轻食/.test(t) ? 'fatLoss' : /塑形/.test(t) ? 'shape' : (f.goal || 'maintain');
      out.ingredients = extractIngredientsFromText(t, f.ingredients);
      const allergySet = new Set((Array.isArray(f.allergies) ? f.allergies : []).map(String));
      if (/乳糖不耐|乳制品过敏|不吃乳制品|不喝牛奶|不要牛奶|无乳/.test(t)) allergySet.add('乳糖');
      if ((cx.feedback('meals') || []).some(x => /乳糖不耐/.test(String(x)))) allergySet.add('乳糖');
      if ((cx.feedback('meals') || []).some(x => /清淡/.test(String(x))) && !f.feel) out._preferLight = true;
      ['乳糖', '麸质', '鸡蛋', '大豆', '海鲜', '花生', '坚果'].forEach(a => {
        if (a === '鸡蛋' && /鸡蛋西红柿|西红柿鸡蛋|番茄炒蛋/.test(t)) return;
        if (new RegExp('对?' + a + '过敏|不吃' + a + '|忌' + a).test(t)) allergySet.add(a);
      });
      out.allergies = [...allergySet];
      out.lactose = allergySet.has('乳糖') || allergySet.has('乳制品');
      out.feel = /生理期|经期|月经/.test(t) ? 'period' : /疲惫|好累|太累/.test(t) ? 'tired' : /感冒|着凉/.test(t) ? 'cold' : (f.feel || 'normal');
      const pm = t.match(/(\d{1,2})\s*人/);
      out.people = pm ? Math.max(1, Math.min(10, parseInt(pm[1], 10))) : (Number(f.people) || cx.mealPeople || 1);
      out.periodHint = out.feel === 'period' || cx.periodEarly || cx.periodSevere;
      out.variant = Number(f.variant || 0);
      if (!hasMin) out.defaults.push(`未填写时长，已按 ${out.minutes} 分钟快手默认`);
      if (!out.ingredients.length) out.defaults.push('未填写现有食材，已按目标搭配推荐');
      if (out.lactose) out.inferred.push('乳糖不耐 → 全方案排除乳制品并给平替');
      if (out.ingredients.length) out.inferred.push('现有食材：' + out.ingredients.join('、'));
      out.inferred.push(`目标 ${out.goal} · ${out.minutes} 分钟`);
      return out;
    }

    if (module === 'sleep') {
      let hours = cx.sleepHours;
      const hm = t.match(/(\d{1,2}(?:\.\d+)?)\s*(小时|h)/i);
      if (hm) hours = parseFloat(hm[1]);
      else if (/不足?6\s*(小时|h)|<6\s*(小时|h)?|只睡了?[四五六]小时|睡得少|没睡够/.test(t)) hours = (hours != null && hours < 6) ? hours : 5.2;
      if (hours == null && f.hours && !Number.isNaN(parseFloat(f.hours))) hours = parseFloat(f.hours);
      out.hours = hours;
      out.lowSleep = (hours != null && hours < 6) || cx.sleepLow;
      out.caffeine = /咖啡|咖啡因|奶茶|浓茶|美式|拿铁|茶多酚/.test(t) || !!f.caffeine;
      out.overwork = /加班|脑子停不下来|停不下来|想太多|大脑兴奋|赶工|工作到很晚|思绪|焦虑/.test(t) || !!f.overwork;
      out.tired = /困|很累|疲惫|没睡好|没精神|没睡够/.test(t) || cx.sleepLow || /很困/.test(t);
      out.late = /熬夜|太晚睡|睡得晚|晚睡/.test(t) || (hours != null && hours < 6);
      out.insomnia = /睡不着|失眠|躺下.*清醒|翻来覆去/.test(t) || /睡不着|失眠/.test(String(f.note || ''));
      out.earlyWake = /早醒|半夜醒|凌晨醒/.test(t);
      if (out.lowSleep) out.inferred.push(`昨晚睡眠 ${hours != null ? hours + 'h' : '不足 6h'} → 午休 20 分钟 + 今晚提前上床`);
      if (out.caffeine) out.inferred.push('咖啡因影响 → 物理降温 + 4-7-8 呼吸');
      if (out.overwork) out.inferred.push('加班/大脑兴奋 → Brain dump + 降温 + 呼吸');
      if (hours == null) out.defaults.push('未记录昨晚睡眠，已按目标作息默认');
      if (!out.lowSleep && !out.caffeine && !out.overwork && !out.insomnia && !out.earlyWake) out.inferred.push('按日常作息维护方案生成');
      return out;
    }

    if (module === 'period') {
      let pain = null;
      const pm = t.match(/(?:痛经|疼痛|疼|痛)\s*(?:评分|程度)?\s*[:：]?\s*(\d{1,2})\s*分?/);
      if (pm) pain = Math.max(0, Math.min(10, parseInt(pm[1], 10)));
      if (/痛经\s*(?:≥|>=|大于等于)?\s*(?:6|7|8|9|10)|(?:6|7|8|9|10)\s*分(?:以上)?|剧痛|很痛|痛得厉害|疼得厉害|痛经明显/.test(t)) pain = Math.max(pain == null ? 0 : pain, 7);
      if (/轻微|一点点|不太痛|轻微不适|隐痛/.test(t)) pain = pain == null ? 3 : Math.min(pain, 3);
      if (/不痛|无痛|没感觉/.test(t)) pain = 0;
      if (/没时间|没空/.test(t)) out.rushed = true;
      let dayOverride = null;
      if (/第\s*[12]\s*(?:~|~|～|-|到|、)?\s*[12]?\s*天/.test(t) || /经期第1天|经期第2天/.test(t)) dayOverride = 2;
      const dm = t.match(/第\s*(\d{1,2})\s*天/);
      if (dm) dayOverride = parseInt(dm[1], 10);
      out.day = dayOverride != null ? dayOverride : cx.cycleDay;
      out.dayOverride = dayOverride;
      out.pain = pain != null ? pain : (cx.pain || 0);
      out.early = out.day != null && out.day <= 2;
      out.severe = out.early || out.pain >= 6;
      out.variant = Number(f.variant || 0);
      out.inferred = [out.day != null ? `周期第 ${out.day} 天` : '未记录周期起点', `疼痛评分 ${out.pain}/10`, out.severe ? '垫上舒缓 RPE≤4 无跳跃' : '按周期阶段护理'];
      if (dayOverride == null && cx.cycleDay == null) out.defaults.push('未记录经期开始日，先按一般经期护理生成');
      return out;
    }

    // 自定义 / 职业模块 / 通用
    out.minutes = _extractMinutes(t, f, null);
    out.gentle = /太累|好累|疲惫|舒缓|轻松点|简单点|太难/.test(t);
    out.harder = /太简单|加量|难一点|进阶/.test(t);
    out.quiet = /只要室内|室内|不想出门|在下雨|不方便出门/.test(t);
    out.noEquipment = /没器械|无器械|徒手/.test(t);
    out.lactose = /乳糖不耐|不吃乳制品/.test(t);
    out.indoor = out.quiet;
    out.day = cx.cycleDay;
    out.periodHint = /生理期|经期|痛经/.test(t) || cx.periodEarly || cx.periodSevere;
    out.variant = Number(f.variant || 0);
    out.domain = f.domain || '';
    if (out.minutes != null && !/(\d{1,3})\s*(分钟|min)/i.test(t)) out.defaults.push(`已按 ${out.minutes} 分钟默认`);
    out.inferred = [raw ? '已解析你的具体需求' : '按默认参数生成'].concat(out.minutes ? [`时长 ${out.minutes} 分钟`] : []);
    return out;
  }

  /* ---------- 反馈解析：一句话微调 ---------- */
  function parseFeedbackFlags(text) {
    const t = String(text || '').trim();
    const fl = { raw: t, gentle: false, easier: false, harder: false, shorter: false, minutes: null, indoor: false, noEquipment: false, lactose: false, game: false, variant: false, jointCare: false, pain: null, caffeine: false, overwork: false, tired: false, insomnia: false, summary: [] };
    if (!t) return fl;
    if (/太累|好累|累了|疲惫|没力气|不想动|很困|太困/.test(t)) { fl.gentle = true; fl.tired = true; fl.summary.push('降低强度/换舒缓版'); }
    if (/太难|做不到|太挑战|不会/.test(t)) { fl.easier = true; fl.summary.push('降低难度'); }
    if (/太简单|太轻松|不够累|加量|难一点|进阶/.test(t)) { fl.harder = true; fl.summary.push('提高一点挑战'); }
    if (/没时间|来不及|时间不够|赶时间|缩短/.test(t)) { fl.shorter = true; fl.summary.push('缩短时长'); }
    const mm = t.match(/(\d{1,3})\s*(分钟|min)/i);
    if (mm) { fl.minutes = Math.max(3, Math.min(180, parseInt(mm[1], 10))); fl.summary.push(`时长改为 ${fl.minutes} 分钟`); }
    if (/只要室内|室内|不想出门|下雨|不方便出门/.test(t)) { fl.indoor = true; fl.summary.push('改为室内/低噪音'); }
    if (/没器械|无器械|徒手|没有器械/.test(t)) { fl.noEquipment = true; fl.summary.push('只用无器械动作'); }
    if (/乳糖不耐|乳制品|不喝牛奶|不要牛奶|不吃奶/.test(t)) { fl.lactose = true; fl.summary.push('排除乳制品并给平替'); }
    if (/亲子游戏|游戏化|改成游戏|故事版|积木版/.test(t)) { fl.game = true; fl.summary.push('改为游戏化/亲子版本'); }
    if (/换一个|换一套|换换|不喜欢|腻了|换个口味|换别的/.test(t)) { fl.variant = true; fl.summary.push('换同受众的另一套方案'); }
    if (/膝盖|膝痛|腰疼|腰痛|受伤|关节/.test(t)) { fl.jointCare = true; fl.gentle = true; fl.summary.push('避开冲击/高风险动作'); }
    const pm = t.match(/(?:痛经|疼痛)\s*(\d{1,2})\s*分?/);
    if (pm) { fl.pain = Math.max(0, Math.min(10, parseInt(pm[1], 10))); fl.summary.push(`疼痛评分 ${fl.pain}/10`); }
    if (/咖啡|咖啡因|奶茶|浓茶/.test(t)) { fl.caffeine = true; fl.summary.push('处理咖啡因影响'); }
    if (/加班|脑子停不下来|想太多/.test(t)) { fl.overwork = true; fl.summary.push('处理大脑兴奋'); }
    if (/睡不着|失眠/.test(t)) { fl.insomnia = true; fl.summary.push('换入睡放松流程'); }
    return fl;
  }

  /* ---------- 3. RuleValidator：领域硬规则校验 ---------- */
  function _stripNegated(text) {
    return String(text || '').replace(/(不|无|避免|禁止|不要|别|勿|不能|不做|不含|排除|代替|替代|平替|换成|改用|严禁|不再)[^，。；;\n]{0,40}/g, ' ');
  }
  function _planText(p) {
    const parts = [p.conclusion, p.cardConclusion, p.cardReason];
    (p.reasons || []).forEach(x => parts.push(x));
    (p.tasks || []).forEach(t => parts.push(t.title, t.desc, t.amountOrDuration, t.tips, ...(t.alternatives || [])));
    (p.keyPrompts || []).forEach(x => parts.push(x));
    (p.examples || []).forEach(x => parts.push(x));
    (p.safetyTips || []).forEach(x => parts.push(x));
    (p.details || []).forEach(d => { parts.push(d.heading); (d.items || []).forEach(x => parts.push(x)); });
    (p.alternatives || []).forEach(a => { parts.push(a.title, a.desc); (a.tips || []).forEach(t => parts.push(t.title, t.keyPoint)); });
    return parts.filter(Boolean).map(String).join('\n');
  }
  function RuleValidator(module, plan, parsed, ctx) {
    const issues = [];
    const p = plan || {};
    const pr = parsed || {};
    const cx = ctx || {};
    const text = _planText(p);
    const posText = _stripNegated(text);
    if (/通用学科|通用年级|本节课课题|易混点与实际应用/.test(text)) issues.push('出现占位词');
    if (!Array.isArray(p.tasks) || p.tasks.length < 3) issues.push('任务少于 3 条');
    if (Array.isArray(p.tasks) && p.tasks.length > 6) issues.push('任务超过 6 条');
    if (!Array.isArray(p.reasons) || p.reasons.length < 2) issues.push('理由少于 2 条');
    if (!Array.isArray(p.safetyTips) || !p.safetyTips.length) issues.push('缺少安全提示');
    if (/^(注意坚持|多运动|均衡饮食|早点睡)[。.!！]?$/.test(String(p.conclusion || '').trim())) issues.push('结论为空话');

    const isLessonCtx = module === 'lesson' || module === 'prepare_lesson'
      || (module === 'custom' && pr.domain === 'teacher' && (pr.lessonInputs || /幼儿园|学前|小学|初中|高中|大学|年级/.test(String(pr.grade || ''))));
    if (isLessonCtx) {
      const grade = String((pr.grade || (pr.lessonInputs && pr.lessonInputs.grade) || (pr.parsed && pr.parsed.grade) || ''));
      if (/幼儿园|学前|小班|中班|大班/.test(grade)) {
        if (/45\s*分钟/.test(text)) issues.push('幼儿园出现 45 分钟');
        if (/自学教材|书面刷题/.test(text)) issues.push('幼儿园出现不适用方法');
        if (!/游戏|积木|实物|故事|手指/.test(text)) issues.push('幼儿园缺少游戏化/实物化');
        const arr = Array.isArray(p.tasks) ? p.tasks : [];
        if (arr.length < 4 || arr.length > 5) issues.push('幼儿园应为 4~5 个短环节');
        arr.forEach(t => {
          const m = String(t.amountOrDuration || t.title || '').match(/(\d{1,2})\s*分钟/);
          if (m && parseInt(m[1], 10) > 5) issues.push('幼儿园单环节超过 5 分钟');
        });
      }
    }
    if (module === 'fitness') {
      const gentle = !!(pr.gentle || pr.feel === 'tired' || pr.jointCare || cx.periodEarly || cx.periodSevere || cx.sleepLow);
      if (gentle && /(跳跃|开合跳|波比|高抬腿|登山跑|HIIT|冲刺)/i.test(posText)) issues.push('舒缓/经期/疲劳场景仍含高强度跳跃动作');
      if (pr.aimedBelly && !/局部减脂不存在|不能局部减脂|不存在局部减脂/.test(text)) issues.push('瘦肚子方案未说明局部减脂不存在');
    }
    if (module === 'meals') {
      const lactose = !!(pr.lactose || cx.lactose || (Array.isArray(pr.allergies) && pr.allergies.some(a => /乳糖|乳制品/.test(String(a)))));
      if (lactose) {
        if (!/无乳糖|豆浆|燕麦奶|平替|排除乳制品/.test(text)) issues.push('乳糖不耐方案缺少排除与平替说明');
        if (/(喝|加入?|倒入?|放|吃|配|来)[^，。；\n]{0,8}(牛奶|酸奶|奶酪|黄油|奶油|芝士)/.test(posText)) issues.push('乳糖不耐方案仍含乳制品');
      }
      const toks = allergenTokensFor(pr.allergies || []);
      if (toks.length) {
        const bad = toks.filter(tok => new RegExp('(吃|喝|加入?|放入?|倒入?|主要食材[^，。；]{0,10})[^，。；\\n]{0,8}' + tok).test(posText));
        if (bad.length) issues.push('含过敏原：' + bad.join('、'));
      }
    }
    if (module === 'sleep') {
      const low = !!(pr.lowSleep || cx.sleepLow);
      if (low) {
        if (!/午休|补觉|小睡/.test(text)) issues.push('睡眠不足缺少午休安排');
        if (!/20\s*分钟/.test(text)) issues.push('午休应为 20 分钟');
        if (!/提前|早于|上床/.test(text)) issues.push('缺少今晚提前上床');
      }
      if (pr.caffeine) {
        if (!/降温|淋浴|泡脚|体温/.test(text) || !/4-7-8|呼吸/.test(text)) issues.push('咖啡因影响缺少物理降温+呼吸');
      }
      if (pr.overwork) {
        if (!/Brain\s*dump|写下|写下来|清空|待办清单/i.test(text) || !/降温|呼吸|淋浴|泡脚/.test(text)) issues.push('大脑兴奋缺少 Brain dump/降温/呼吸');
      }
    }
    if (module === 'period') {
      const severe = !!(pr.severe || cx.periodEarly || cx.periodSevere);
      if (severe) {
        if (/(开合跳|波比|跳跃|高抬腿|HIIT|倒立|大重量)/i.test(posText)) issues.push('经期/痛经方案含跳跃或高强度');
        if (!/RPE\s*[≤<=]?\s*4|舒缓|低强度/.test(text)) issues.push('经期方案未标注 RPE≤4/舒缓');
        if (!/热敷|温热|补铁/.test(text)) issues.push('经期方案缺少热敷/温热补铁');
        if (!/就医|医生/.test(text)) issues.push('经期方案缺少就医边界');
      }
    }
    if ((module === 'custom' && (pr.domain === 'lawyer' || pr.domain === 'law'))) {
      if (/(法|条例|解释|规定|办法|法典)[^，。；\n]{0,14}第\s*[一二三四五六七八九十百千0-9]+\s*条|第\s*[一二三四五六七八九十百千0-9]+\s*条[^，。；\n]{0,8}(规定|之规定)|《[^》]{2,20}》\s*第\s*[一二三四五六七八九十百千0-9]+\s*条/.test(text)) issues.push('疑似编造具体法条编号');
      if (!/官方|不替代|核验/.test(text)) issues.push('法律方案缺少官方来源/核验提示');
    }
    if ((module === 'custom' && (pr.domain === 'researcher' || pr.domain === 'student')) || module === 'research') {
      if (/\b10\.\d{4,9}\/\S+/.test(text) || /arXiv:\s*\d{4}\.\d{4,5}/i.test(text)) issues.push('疑似编造论文 DOI/编号');
      if (pr.domain === 'researcher' && !/不编造|不以官方|核验|检索入口|arXiv|PubMed|Scholar/.test(text)) issues.push('科研方案缺少检索入口/不编造提示');
    }
    return { ok: issues.length === 0, issues };
  }

  /* ---------- 4. 统一方案规整 ---------- */
  function normalizeEnginePlan(plan, module, parsed, ctx, fallback) {
    const src = _safeJSONClone(plan || {});
    const fb = fallback ? _safeJSONClone(fallback) : {};
    const p = Object.assign({}, fb, src);
    p.module = module;
    p.parsed = Object.assign({}, fb.parsed || {}, src.parsed || {}, parsed || {});
    if (parsed && parsed.lessonInputs) p.parsed.lessonInputs = Object.assign({}, parsed.lessonInputs);
    p.userGoal = p.userGoal || p.parsed.raw || (parsed && parsed.raw) || p.title || '';
    if (!p.conclusion) p.conclusion = fb.conclusion || p.cardConclusion || '';
    if (!p.conclusion) p.conclusion = '今日方案已生成，按下面步骤执行即可';
    p.cardConclusion = p.conclusion;
    p.cardReason = p.cardReason || fb.cardReason || (p.reasons && p.reasons[0]) || '';

    let reasons = Array.isArray(src.reasons) ? src.reasons.filter(Boolean).map(String) : [];
    if (reasons.length < 2 && Array.isArray(fb.reasons)) {
      fb.reasons.forEach(r => { if (reasons.length < 4 && !reasons.includes(r)) reasons.push(String(r)); });
    }
    if (reasons.length < 2) {
      const defaults = (p.parsed && p.parsed.defaults) || [];
      defaults.forEach(r => { if (reasons.length < 3 && !reasons.includes(r)) reasons.push(String(r)); });
    }
    if (reasons.length < 2) reasons.push('已按你的输入与当前身体/环境状态生成可执行步骤');
    p.reasons = reasons.slice(0, 4);

    const normTasks = (arr) => (Array.isArray(arr) ? arr : []).map((t, i) => {
      if (typeof t === 'string') return { title: t, desc: '', amountOrDuration: '10 分钟', tips: '', alternatives: [], done: false };
      return {
        title: String(t.title || t.name || t.dish || ('步骤 ' + (i + 1))),
        desc: String(t.desc || t.detail || t.keyPoint || t.tips || ''),
        amountOrDuration: String(t.amountOrDuration || t.durationOrAmount || t.prescription || t.reps || '10 分钟'),
        tips: String(t.tips || t.keyPoint || t.cue || t.desc || ''),
        alternatives: Array.isArray(t.alternatives) ? t.alternatives.map(String) : (Array.isArray(t.alts) ? t.alts.map(String) : []),
        done: false,
      };
    });
    let tasks = normTasks(src.tasks);
    if (tasks.length < 3 && Array.isArray(fb.tasks)) {
      normTasks(fb.tasks).forEach(t => { if (tasks.length < 6 && !tasks.some(x => x.title === t.title)) tasks.push(t); });
    }
    if (tasks.length > 6) tasks = tasks.slice(0, 6);
    if (!tasks.length) tasks = normTasks(fb.tasks);
    p.tasks = tasks;

    const arrStr = (v, fbArr) => {
      let a = Array.isArray(v) ? v.filter(Boolean).map(String) : [];
      if (!a.length && Array.isArray(fbArr)) a = fbArr.filter(Boolean).map(String);
      return a;
    };
    p.keyPrompts = arrStr(src.keyPrompts, fb.keyPrompts);
    if (!p.keyPrompts.length) p.keyPrompts = p.tasks.slice(0, 3).map(t => `${t.title}：${t.tips || t.desc || '按要点完成'}`.slice(0, 80));
    p.examples = arrStr(src.examples, fb.examples);
    if (!p.examples.length) p.examples = p.tasks.slice(0, 2).map(t => `${t.title}：${(t.desc || t.tips || '').slice(0, 60)}`);
    p.safetyTips = arrStr(src.safetyTips, fb.safetyTips);
    if (!p.safetyTips.length) p.safetyTips = ['量力而行，身体不适或涉及健康/法律/财务等专业问题请咨询专业人员'];

    let alts = Array.isArray(src.alternatives) ? src.alternatives : [];
    if (!alts.length && Array.isArray(fb.alternatives)) alts = fb.alternatives;
    if (!alts.length) alts = [
      { title: '缩短版', desc: '时间不够时只做前两步，每步 5~10 分钟。', tips: p.tasks.slice(0, 2).map(t => ({ title: t.title, durationOrAmount: '5~10 分钟', keyPoint: t.tips || t.desc })) },
    ];
    p.alternatives = alts.map(a => ({
      title: String(a.title || '备选方案'),
      desc: String(a.desc || a.description || ''),
      tips: Array.isArray(a.tips) ? a.tips.map(t => ({ title: String(t.title || ''), durationOrAmount: String(t.durationOrAmount || t.amountOrDuration || ''), keyPoint: String(t.keyPoint || t.tips || t.desc || '') })) : [],
    }));

    if (!p.metrics || typeof p.metrics !== 'object') p.metrics = fb.metrics || { items: [] };
    if (!Array.isArray(p.metrics.items)) p.metrics.items = [];
    if (!p.metrics.items.length && fb.metrics && Array.isArray(fb.metrics.items)) p.metrics.items = fb.metrics.items;
    if (!p.metrics.items.length) p.metrics.items = [{ label: '今日任务', value: p.tasks.length + ' 项' }];
    if (!p.metrics.dailyTarget) p.metrics.dailyTarget = p.tasks.length;
    if (!p.metrics.unit) p.metrics.unit = '项';
    if (!p.metrics.track) p.metrics.track = 'tasks';

    if (!Array.isArray(p.details) || !p.details.length) p.details = Array.isArray(fb.details) ? fb.details : [];
    if (!Array.isArray(p.dailyTips) || !p.dailyTips.length) {
      p.dailyTips = p.tasks.map(t => ({ title: t.title, durationOrAmount: t.amountOrDuration, keyPoint: t.desc || t.tips }));
    }
    if (!Array.isArray(p.library)) p.library = [];
    if (!p.library.length && Array.isArray(fb.library)) p.library = fb.library;
    if (!p.library.length) {
      (p.details || []).forEach(sec => (sec.items || []).forEach(it => {
        const str = String(it); const idx = str.indexOf('：');
        p.library.push({ category: sec.heading || '清单', title: idx > 0 ? str.slice(0, idx) : str.slice(0, 16), desc: idx > 0 ? str.slice(idx + 1) : str, keywords: ((sec.heading || '') + ' ' + str).toLowerCase() });
      }));
      if (!p.library.length) p.library.push({ category: '说明', title: p.title || p.name || module, desc: p.conclusion, keywords: module });
    }
    p.visualization = Object.assign({ type: 'tasks', title: '今日完成进度与近 7 天趋势', note: '勾选任务或打卡后自动更新' }, fb.visualization || {}, src.visualization || {});
    p.recordFields = Object.assign({ placeholder: '记录今天完成了什么…' }, fb.recordFields || {}, src.recordFields || {});
    if (!p.subtitle) p.subtitle = fb.subtitle || '';
    ['lookup', 'type', 'sceneKey', 'sceneLabel', 'slots', 'sceneValues', 'generated', 'extra', 'presetId', 'occupationId', 'icon', 'color'].forEach(k => {
      if (p[k] === undefined && fb[k] !== undefined) p[k] = fb[k];
    });
    if (!p.updatedAt) p.updatedAt = new Date().toISOString();
    return p;
  }

  /* ---------- 5. PlanGenerator：本地参数化生成 ---------- */
  function buildEngineLessonPlan(parsed, ctx, state, opts) {
    const inputs = parsed.lessonInputs || { grade: parsed.grade, subject: parsed.subject, topic: parsed.topic, minutes: parsed.minutes, method: parsed.method, level: parsed.level };
    if (parsed.feedback && parsed.feedback.raw) {
      // 微调：时长/方法/难度
      if (parsed.easier) inputs.minutes = String(Math.max(10, Math.round(parseInt(inputs.minutes, 10) * 0.8)));
      if (parsed.harder) inputs.level = (inputs.level ? inputs.level + '；' : '') + '需要更有挑战的分层任务';
    }
    const plan = buildLessonPlan(inputs);
    plan.parsed = Object.assign({}, parsed, { lesson: inputs });
    return plan;
  }

  function _fitEx(id) { return FITNESS_LIBRARY.find(e => e.id === id) || null; }
  function _fitTaskFromEx(ex, sets, tag) {
    const alt = (ex.alt || []).map(a => `${a.c} → 换「${a.n}」(${a.p})`);
    if (!alt.length) alt.push('降阶：减少次数/缩短时间，动作放慢；刺痛立即停止');
    return {
      title: ex.name,
      desc: (ex.cues || []).join('；') || '动作放慢，保持呼吸',
      amountOrDuration: sets ? `${sets} 组 × ${ex.reps}` : ex.reps,
      tips: (ex.cues || [])[0] || '动作标准优先，保持呼吸均匀',
      alternatives: alt,
    };
  }
  function buildEngineFitnessPlan(parsed, ctx, state, opts) {
    const cx = ctx || ContextResolver(state || {});
    const pr = parsed || {};
    const minutes = Math.max(5, Math.min(120, parseInt(pr.minutes, 10) || 15));
    const goal = pr.goal || 'shape';
    const focus = pr.focus || 'full';
    const level = pr.level || 'beginner';
    const equipment = pr.equipment || 'none';
    const gentle = !!pr.gentle || pr.feel === 'tired' || pr.feel === 'sore' || !!pr.jointCare || cx.periodEarly || cx.periodSevere || cx.sleepLow || cx.highIntensityYesterday;
    const periodActive = !!(pr.periodHint || cx.periodEarly || cx.periodSevere);
    const reasons = [];
    const ctxNotes = Array.isArray(pr.contextNotes) ? pr.contextNotes.slice() : [];
    const gentleMin = Math.min(minutes, periodActive || pr.feel === 'tired' ? 12 : 15);
    const usedMin = gentle ? gentleMin : minutes;

    let tasks = [];
    let title = '';
    let intensity = '中等';
    let rpe = 'RPE 5~6';
    let kcal = Math.round(usedMin * 7);

    if (gentle) {
      intensity = '低'; rpe = 'RPE≤4';
      const ids = periodActive
        ? ['cat_cow', 'breathing', 'child_pose', 'neck_stretch', 'shoulder_stretch', 'hamstring_stretch']
        : (pr.jointCare ? ['cat_cow', 'breathing', 'glute_bridge', 'dead_bug', 'neck_stretch', 'shoulder_stretch'] : ['cat_cow', 'child_pose', 'breathing', 'neck_stretch', 'shoulder_stretch', 'glute_bridge']);
      const picked = ids.map(_fitEx).filter(Boolean).slice(0, 5);
      while (picked.length < 3) picked.push(_fitEx('breathing'));
      tasks = picked.map((ex, i) => _fitTaskFromEx(ex, (ex.id === 'breathing' ? 0 : 2), 'gentle'));
      if (periodActive) {
        tasks[Math.min(tasks.length - 1, 1)].desc = '垫上缓慢进行，RPE≤4，不跳跃、不倒立、不挤压腹部；不适立刻停';
      }
      title = `${usedMin} 分钟垫上舒缓恢复（${periodActive ? '经期友好' : (pr.jointCare ? '低冲击护腰膝' : '舒缓拉伸')} · RPE≤4 · 无跳跃）`;
      kcal = Math.round(usedMin * 3.2);
      reasons.push(`已按「${usedMin} 分钟舒缓恢复 · 无跳跃 · RPE≤4」生成`);
      reasons.push(ctxNotes[0] || (periodActive ? '生理期第 1~2 天/痛经≥6 → 改垫上舒缓，避免跳跃、倒立和腹部挤压' : pr.jointCare ? '腰/膝/腕不适 → 避开冲击和负重，换低冲击动作' : '按你的状态降低强度：今天以恢复为主，不安排高强度'));
    } else if (pr.aimedBelly || focus === 'core') {
      const ids = ['dead_bug', 'plank', 'bicycle_crunch', 'glute_bridge', 'jog_in_place'];
      if (pr.quiet) ids[4] = 'march';
      const picked = ids.map(_fitEx).filter(Boolean);
      tasks = [
        { title: '热身：原地踏步 + 猫牛式（2 分钟）', desc: '先原地踏步 60 秒，再做猫牛式 8 次，活动腰背和髋部', amountOrDuration: '2 分钟', tips: '呼吸均匀，不憋气', alternatives: ['只做原地踏步 1 分钟'] },
        ...picked.slice(0, 4).map(ex => _fitTaskFromEx(ex, 3, 'core')),
        _fitTaskFromEx(picked[4] || _fitEx('jog_in_place'), 2, 'cardio'),
      ];
      title = `瘦肚子 ${usedMin} 分钟：核心塑形 + 全身燃脂（无器械${level === 'beginner' ? ' · 新手友好' : ''}）`;
      intensity = '中等'; rpe = 'RPE 5~6'; kcal = Math.round(usedMin * 7.5);
      reasons.push(`已按「瘦肚子 · ${usedMin} 分钟 · 无器械 · ${level === 'beginner' ? '新手' : '有基础'}」生成：核心塑形 + 低冲击有氧`);
      reasons.push('局部减脂不存在：脂肪是全身消耗的，卷腹不能定向减肚子；方案靠核心塑形 + 有氧 + 饮食热量缺口共同起效');
      reasons.push(cx.workoutDone ? '今天已运动过 → 本方案作为补充，量力完成' : '今天还没运动 → 5 个动作共 ' + usedMin + ' 分钟，先完成第一组就算开始');
      if (cx.workoutDone) { /* keep */ }
    } else {
      const groupsMap = { full: null, chest: ['胸', '臂'], back: ['背', '臂'], legs: ['腿', '臀'], arms: ['肩', '臂'], recovery: ['恢复'] };
      const groups = groupsMap[focus] || null;
      let pool = FITNESS_LIBRARY.filter(ex => {
        if (groups && !groups.includes(ex.group)) return false;
        if (pr.quiet && NOISY_EXERCISES[ex.id]) return false;
        const need = EQUIPMENT_NEEDS[ex.id];
        if (need && need !== equipment) return false;
        if (pr.jointCare && (ex.risks || []).some(r => /膝|腰/.test(r))) return false;
        return true;
      });
      if (pool.length < 3) pool = FITNESS_LIBRARY.filter(ex => !(pr.quiet && NOISY_EXERCISES[ex.id]) && (!EQUIPMENT_NEEDS[ex.id] || EQUIPMENT_NEEDS[ex.id] === equipment));
      const seenGroups = {};
      const picked = [];
      const order = ['核心', '臀', '腿', '背', '胸', '肩', '臂', '心肺', '恢复'];
      for (let round = 0; picked.length < 5 && round < 8; round++) {
        for (const g of (groups || order)) {
          const ex = pool.find(e => e.group === g && !picked.includes(e) && (seenGroups[g] || 0) <= round);
          if (ex && picked.length < 5) { picked.push(ex); seenGroups[g] = (seenGroups[g] || 0) + 1; }
        }
      }
      pool.forEach(ex => { if (picked.length < 5 && !picked.includes(ex)) picked.push(ex); });
      tasks = picked.slice(0, 5).map(ex => _fitTaskFromEx(ex, 3, 'main'));
      const goalLabel = goal === 'muscle' ? '增肌力量' : goal === 'fatLoss' ? '减脂燃脂' : '全身塑形';
      title = `${goalLabel} ${usedMin} 分钟（${focus === 'full' ? '全身' : (FITNESS_FOCUSES.find(x => x.key === focus) || {}).label || focus} · ${equipment === 'none' ? '无器械' : equipment} · ${level === 'beginner' ? '新手' : '有基础'}）`;
      intensity = level === 'beginner' ? '中低' : '中高'; rpe = level === 'beginner' ? 'RPE 5~6' : 'RPE 6~7'; kcal = Math.round(usedMin * (goal === 'fatLoss' ? 8 : 6.5));
      reasons.push(`已按「${goalLabel} · ${usedMin} 分钟 · ${equipment === 'none' ? '无器械' : equipment} · ${level === 'beginner' ? '新手' : '有基础'}」生成 ${tasks.length} 个动作`);
      if (pr.quiet) reasons.push('已避开跳跃/高噪音动作，适合宿舍或夜间');
      if (pr.jointCare) reasons.push('已避开对腰/膝有风险的动作');
      ctxNotes.forEach(n => { if (!reasons.includes(n)) reasons.push(n); });
      if (!reasons.length) reasons.push('按你的目标选择动作，组间休息 30~60 秒');
    }

    if (pr.feedback && pr.feedback.raw) {
      reasons.unshift(`已按你的微调「${pr.feedback.raw}」重算：${(pr.feedback.summary || []).join('、') || '调整强度与时长'}`);
    }
    if (reasons.length < 2) reasons.push('组间休息 30~60 秒，动作标准优先于数量');
    reasons.splice(4);

    const mainBtn = gentle
      ? { title: '如果今天连拉伸也不想做', desc: '只做 3 分钟腹式呼吸 + 颈肩放松也算完成。', tips: [{ title: '腹式呼吸 3 分钟', durationOrAmount: '3 分钟', keyPoint: '吸气 4 秒、呼气 6 秒，肩颈放松' }] }
      : { title: '更短 8 分钟版', desc: '只做前 3 个动作，各 2 组，保持训练连续性。', tips: tasks.slice(0, 3).map(t => ({ title: t.title, durationOrAmount: '2 组', keyPoint: t.tips })) };
    const alt2 = gentle
      ? { title: '睡前 5 分钟版', desc: '只保留腹式呼吸 + 一个拉伸动作。', tips: tasks.slice(0, 2).map(t => ({ title: t.title, durationOrAmount: '3 分钟', keyPoint: t.tips })) }
      : { title: pr.quiet ? '低噪音版' : '无跳跃舒缓版', desc: '去掉冲击动作，放慢节奏，仍保留核心塑形。', tips: tasks.slice(0, 3).map(t => ({ title: t.title, durationOrAmount: '2 组', keyPoint: '放慢速度，不跳跃' })) };

    const safety = [];
    if (pr.aimedBelly || focus === 'core') safety.push('局部减脂不存在：仰卧起坐/卷腹不能定向减掉肚子脂肪；靠全身热量缺口 + 核心塑形 + 有氧，腰围才会变化');
    if (gentle) safety.push(`今天已按状态降强度：${rpe}，无跳跃、不憋气；如果仍不适就只做呼吸放松`);
    if (periodActive) safety.push('生理期第 1~2 天或痛经≥6：只做垫上舒缓，禁止跳跃、HIIT、大重量负重和倒立；疼痛持续加重、止痛药无效或经量异常增多请及时就医');
    if (pr.jointCare) safety.push('腰/膝/腕不适：出现关节刺痛立即停止，换成低冲击替代动作；有旧伤或基础疾病先咨询医生');
    safety.push('新手先保证动作标准：每组最后 1~2 次感觉吃力即可；出现头晕、胸闷、关节刺痛立即停止');
    safety.push('练前热身 2 分钟、练后拉伸 2 分钟；组间休息 30~60 秒，别憋气');

    const plan = {
      module: 'fitness', icon: 'fitness', color: '#6B9B6E',
      title, conclusion: title, cardConclusion: title,
      cardReason: reasons[0] || '',
      reasons,
      tasks,
      keyPrompts: tasks.map(t => `${t.title}：${t.tips}`),
      examples: tasks.slice(0, 3).map(t => `${t.title} · ${t.amountOrDuration}：${t.desc}`),
      safetyTips: safety,
      alternatives: [mainBtn, alt2],
      details: [
        { heading: '🎯 训练方案', items: [`目标：${title}`, `强度：${intensity} · ${rpe}`, `预计消耗：约 ${kcal} 千卡`, `组间休息 30~60 秒；动作标准优先于数量`] },
        { heading: '🧭 动作与替代', items: tasks.map(t => `${t.title} · ${t.amountOrDuration}：${t.desc}${t.alternatives && t.alternatives.length ? '（替代：' + t.alternatives.join('；') + '）' : ''}`) },
        { heading: '⚠️ 禁忌与调整', items: safety },
      ],
      metrics: { items: [{ label: '时长', value: `${usedMin} 分钟` }, { label: '强度', value: `${intensity} · ${rpe}` }, { label: '动作', value: `${tasks.length} 个` }, { label: '预计消耗', value: `约 ${kcal} 千卡` }], dailyTarget: tasks.length, unit: '个动作', track: 'tasks' },
      visualization: { type: 'tasks', title: '今日动作完成与近 7 天训练时长', note: '勾选动作、完成计时器打卡，近 7 天图表自动更新' },
      recordFields: { placeholder: `如：完成「${title}」，${tasks.length} 个动作，体感/完成组次…` },
      userGoal: pr.raw || title,
      parsed: pr,
    };
    return plan;
  }

  function _dishNutrition(name, ings) {
    const table = {
      '鸡蛋': { kcal: 140, protein: 12 }, '西红柿': { kcal: 30, protein: 1.5 }, '番茄': { kcal: 30, protein: 1.5 },
      '鸡胸肉': { kcal: 165, protein: 31 }, '西兰花': { kcal: 35, protein: 3 }, '牛肉': { kcal: 190, protein: 26 },
      '猪肉': { kcal: 220, protein: 20 }, '豆腐': { kcal: 90, protein: 9 }, '菠菜': { kcal: 25, protein: 3 },
      '米饭': { kcal: 116, protein: 2.6 }, '面条': { kcal: 140, protein: 5 }, '燕麦': { kcal: 120, protein: 4 },
      '虾': { kcal: 100, protein: 20 }, '鱼': { kcal: 130, protein: 20 }, '土豆': { kcal: 80, protein: 2 },
      '黄瓜': { kcal: 15, protein: 1 }, '白菜': { kcal: 20, protein: 1.5 }, '胡萝卜': { kcal: 40, protein: 1 },
      '青椒': { kcal: 25, protein: 1 }, '茄子': { kcal: 30, protein: 1 }, '冬瓜': { kcal: 15, protein: 0.5 },
    };
    let kcal = 60; // 少量油/调料
    let protein = 0;
    (ings || []).forEach(ing => {
      const hit = Object.keys(table).find(k => String(ing).includes(k));
      if (hit) { kcal += table[hit].kcal; protein += table[hit].protein; }
    });
    if (!protein) protein = Math.round(kcal / 25);
    return { kcal: Math.round(kcal / 10) * 10, protein: Math.max(6, Math.round(protein)) };
  }
  function buildEngineMealsPlan(parsed, ctx, state, opts) {
    const cx = ctx || ContextResolver(state || {});
    const pr = parsed || {};
    const minutes = Math.max(5, Math.min(60, parseInt(pr.minutes, 10) || 20));
    const goal = pr.goal || 'maintain';
    const allergies = Array.isArray(pr.allergies) ? pr.allergies.slice() : (cx.allergies || []).slice();
    const lactose = !!(pr.lactose || isLactoseFree(allergies) || cx.lactose);
    if (lactose && !allergies.some(a => /乳糖|乳制品/.test(a))) allergies.push('乳糖');
    const ings = Array.isArray(pr.ingredients) && pr.ingredients.length ? pr.ingredients.slice() : [];
    const feel = pr.feel || 'normal';
    const people = pr.people || 1;
    const reasons = [];
    let tasks = [];
    let title = '';
    let kcal = 0, protein = 0;
    let dishName = '';
    let ingredientsList = [];
    let steps = [];
    let swapLines = [];

    const allMatches = matchDishes(ings.join(','));
    let candidates = allMatches.filter(m => !hasAllergen(m.name + ' ' + (m.ing || []).join(' '), allergies));
    const filteredOut = allMatches.filter(m => hasAllergen(m.name + ' ' + (m.ing || []).join(' '), allergies));
    if (filteredOut.length) reasons.push(`已排除含忌口的菜：${filteredOut.slice(0, 3).map(d => d.name).join('、')}`);
    if (lactose) reasons.push('乳糖不耐 → 全方案排除牛奶/酸奶/奶酪/黄油/奶油，并给出平替');

    if (candidates.length) {
      const chosen = candidates.filter(d => d.min <= Math.max(minutes + 5, 15))[0] || candidates[0];
      dishName = chosen.name;
      const ingsUsed = chosen.ing.filter(i => ings.some(h => normalizeIng(h) === normalizeIng(i) || h.includes(normalizeIng(i)) || normalizeIng(i).includes(h)));
      const nutr = _dishNutrition(chosen.name, ingsUsed.length ? ingsUsed : chosen.ing);
      kcal = nutr.kcal; protein = nutr.protein;
      const canMakeNow = chosen.missing.filter(m => !/油|盐|葱|蒜|姜|糖|酱/.test(m));
      reasons.push(`你现有 ${ings.join('、')} → 优先推荐现在就能做的「${dishName}」（约 ${chosen.min} 分钟）`);
      if (canMakeNow.length) reasons.push(`还差配料：${canMakeNow.join('、')}，可省略或替换成现有调料`);
      else reasons.push('食材齐全，不需要先买菜，10 分钟内可完成');
      reasons.push(`目标 ${goal === 'fatLoss' ? '减脂' : goal === 'muscle' ? '增肌' : goal === 'shape' ? '塑形' : '均衡'} → 少油快炒 + 半份主食 + 一份蔬菜，约 ${kcal} 千卡 / 蛋白质 ${protein}g`);
      if (feel === 'period' || cx.periodEarly || cx.periodSevere) reasons.push('生理期/经期 → 选温热好消化的做法，搭配温热补铁食材');
      ingredientsList = ingsUsed.length ? ingsUsed : chosen.ing;
      steps = dishName === '西红柿炒鸡蛋'
        ? ['西红柿 1~2 个洗净切块；鸡蛋 2 个加少许盐打散', '热锅少油（约 5g），倒入蛋液快速滑炒至刚凝固盛出', '锅中留底油下西红柿，中火炒出汁（可加 1 勺水），倒回鸡蛋合炒 30 秒调味出锅']
        : [`把 ${ingredientsList.join('、')} 洗净切好`, `热锅少油，按易熟程度依次下锅翻炒/煮熟`, '少盐少酱调味，尝味后出锅；保证食材完全熟透'];
    } else if (ings.length) {
      // 已有食材但没有匹配菜（或全被忌口过滤）：按食材组合给通用快手菜
      dishName = ings.slice(0, 2).join(' + ') + ' 快手小炒';
      const nutr = _dishNutrition(dishName, ings);
      kcal = nutr.kcal; protein = nutr.protein;
      ingredientsList = ings;
      reasons.push(`现有食材 ${ings.join('、')} 没有命中固定菜谱，已按食材生成「${dishName}」做法`);
      reasons.push(`目标 ${goal === 'fatLoss' ? '减脂' : goal === 'muscle' ? '增肌' : '均衡'} → 少油少盐，配半份主食 + 一份蔬菜，约 ${kcal} 千卡 / 蛋白质 ${protein}g`);
      steps = [`把 ${ings.join('、')} 洗净切好`, '热锅少油，先下不易熟的食材，再下易熟食材快炒/煮熟', '少盐少酱调味，鸡蛋/肉类务必炒熟煮透后出锅'];
    } else {
      // 无食材：按目标/状态推荐组合
      const combos = {
        fatLoss: { name: '番茄炒蛋 + 清炒西兰花 + 半碗杂粮饭', ings: ['西红柿', '鸡蛋', '西兰花', '米饭'], steps: ['西红柿切块、鸡蛋打散；西兰花掰小朵焯水 1 分钟', '少油炒蛋盛出，下西红柿炒出汁后合炒，少盐调味', '另起锅少油清炒西兰花；配半碗杂粮饭（约 100g）一起装盘'], kcal: 470, protein: 24 },
        muscle: { name: '鸡胸肉炒西兰花 + 杂粮饭', ings: ['鸡胸肉', '西兰花', '米饭'], steps: ['鸡胸肉切块用少许盐/黑胡椒抓匀，西兰花焯水', '少油煎炒鸡胸至变色熟透，下西兰花合炒', '配一碗杂粮饭（约 150g），少盐调味'], kcal: 560, protein: 45 },
        period: { name: '番茄牛肉汤面 + 烫菠菜', ings: ['西红柿', '牛肉', '菠菜', '面条'], steps: ['牛肉切薄片焯水去浮沫；西红柿切块炒软加水煮开', '下面条煮熟，放牛肉片和菠菜烫熟', '少盐调味，趁温热吃；避免同餐浓茶咖啡'], kcal: 520, protein: 30 },
        maintain: { name: '番茄炒蛋 + 蒜蓉菠菜 + 杂粮饭', ings: ['西红柿', '鸡蛋', '菠菜', '米饭'], steps: ['西红柿切块、鸡蛋打散；菠菜洗净', '少油炒蛋盛出，再炒西红柿合炒出锅', '蒜蓉少油炒菠菜，配一碗杂粮饭'], kcal: 520, protein: 24 },
      };
      const periodNow = feel === 'period' || cx.periodEarly || cx.periodSevere;
      const key = periodNow ? 'period' : (goal === 'fatLoss' ? 'fatLoss' : goal === 'muscle' ? 'muscle' : 'maintain');
      const combo = combos[key];
      dishName = combo.name; ingredientsList = combo.ings; steps = combo.steps; kcal = combo.kcal; protein = combo.protein;
      reasons.push(`没填写现有食材 → 按${goal === 'fatLoss' ? '减脂' : goal === 'muscle' ? '增肌' : feel === 'period' ? '经期温热补铁' : '均衡'}目标搭配「${dishName}」（约 ${kcal} 千卡 / 蛋白质 ${protein}g）`);
    }

    //  lactose / allergen safety
    if (lactose) {
      swapLines.push('饮品平替：无糖豆浆 / 燕麦奶 / 无乳糖牛奶（三选一）；大豆过敏者选燕麦奶或无乳糖牛奶');
      swapLines.push('烹饪用油用植物油，不用黄油/奶油；避开奶茶、拿铁、奶油浓汤、芝士焗饭、奶油蛋糕');
    }
    if (allergies.some(a => /鸡蛋/.test(String(a)))) swapLines.push('鸡蛋过敏：把鸡蛋换成鸡胸肉/豆腐/虾（海鲜不过敏时）');
    if (allergies.some(a => /大豆/.test(String(a)))) swapLines.push('大豆过敏：豆浆换成燕麦奶或无乳糖牛奶，豆腐换成鸡蛋/鸡肉');
    if (allergies.some(a => /海鲜/.test(String(a)))) swapLines.push('海鲜过敏：鱼虾换成鸡蛋/鸡胸肉/豆腐');

    const isDish10 = minutes <= 12;
    tasks.push({
      title: `备菜（${Math.max(1, Math.round(minutes * 0.25))} 分钟）`,
      desc: `准备：${ingredientsList.join('、')}；洗净切好，鸡蛋打散/肉类切薄（${people > 1 ? people + ' 人份' : '1 人份'}）`,
      amountOrDuration: `${Math.max(1, Math.round(minutes * 0.25))} 分钟`,
      tips: '先烧一壶水/洗好锅，边备菜边热锅省时间', alternatives: ['昨晚提前洗切好放冰箱'],
    });
    tasks.push({
      title: `快手烹饪：${dishName}（${Math.max(3, Math.round(minutes * 0.5))} 分钟）`,
      desc: steps.join(' → '),
      amountOrDuration: `${Math.max(3, Math.round(minutes * 0.5))} 分钟`,
      tips: isDish10 ? '10 分钟版：少油大火快炒，鸡蛋刚凝固就盛出更嫩' : '少油少盐，鸡蛋和肉类务必炒熟煮透',
      alternatives: ['想更省事：番茄蛋汤（水开后下番茄和蛋液，3 分钟出锅）'],
    });
    const sideKcal = 110;
    const tPrep = Math.max(1, Math.round(minutes * 0.2));
    const tCook = Math.max(3, Math.round(minutes * 0.5));
    const tSide = Math.max(1, minutes - tPrep - tCook - 2);
    tasks[0].title = `备菜（${tPrep} 分钟）`; tasks[0].amountOrDuration = `${tPrep} 分钟`;
    tasks[1].title = `快手烹饪：${dishName}（${tCook} 分钟）`; tasks[1].amountOrDuration = `${tCook} 分钟`;
    tasks.push({
      title: `搭配主食与蔬菜（${tSide} 分钟）`,
      desc: `配半碗米饭/杂粮饭（约 100g，约 110 千卡）+ 一份清炒/白灼青菜；合计约 ${kcal + sideKcal} 千卡，蛋白质约 ${protein}g`,
      amountOrDuration: `${tSide} 分钟`,
      tips: '减脂期主食减半但别不吃；增肌期主食加到一碗',
      alternatives: ['主食换玉米/红薯/燕麦'],
    });
    tasks.push({
      title: lactose ? '避开乳制品与过敏原（1 分钟）' : '过敏原与搭配检查（1 分钟）',
      desc: lactose ? '本餐不加牛奶、黄油、奶油、奶酪；饮品选无糖豆浆/燕麦奶/无乳糖牛奶；外食避开奶油浓汤和芝士类' : (allergies.length ? '已排除：' + allergies.join('、') + '；开火前再核对配料表' : '生熟分开，少油少盐；如鸡蛋过敏可换鸡胸肉/豆腐'),
      amountOrDuration: '1 分钟',
      tips: lactose ? '乳糖不耐平替：无糖豆浆 / 燕麦奶 / 无乳糖牛奶' : '配料表里“乳清/奶粉/黄油/奶油”也算乳制品',
      alternatives: ['外出就餐：点清炒时蔬 + 清蒸鱼/白灼虾 + 半碗饭'],
    });
    tasks.push({
      title: '吃完打卡并记录体感',
      desc: `记录吃了几分饱、是否胀气/不适，方便明天调整份量`,
      amountOrDuration: '1 分钟',
      tips: '七分饱，细嚼慢咽', alternatives: ['只记一句感受'],
    });

    goalTitle();
    function goalTitle() {
      const gLabel = goal === 'fatLoss' ? '减脂' : goal === 'muscle' ? '增肌' : goal === 'shape' ? '塑形' : '均衡';
      title = `${gLabel} · ${minutes} 分钟 · ${dishName}（约 ${kcal + sideKcal} 千卡 · 蛋白质约 ${protein}g${lactose ? ' · 已排除乳制品' : ''}）`;
    }
    reasons.unshift(`已解析「${minutes} 分钟 · ${goal === 'fatLoss' ? '减脂' : goal === 'muscle' ? '增肌' : goal === 'shape' ? '塑形' : '均衡'}${ings.length ? ' · 食材 ' + ings.join('、') : ''}${lactose ? ' · 乳糖不耐' : ''}」→ 生成具体菜谱与步骤`);
    if (cx.todayHighIntensity) reasons.splice(2, 0, '今天已完成高强度训练 → 晚餐蛋白质略增（加一个鸡蛋或一杯无糖豆浆），并注意补水与拉伸恢复');
    if (feel === 'period' || cx.periodEarly || cx.periodSevere) reasons.splice(2, 0, '生理期 → 优先温热熟食 + 补铁食材（红肉/鸭血/菠菜 + 维C水果）');
    reasons.splice(4);

    const safety = [];
    if (lactose) safety.push('乳糖不耐：全方案已排除牛奶、酸奶、奶酪、黄油、奶油、芝士；平替选无糖豆浆/燕麦奶/无乳糖牛奶，牛奶过敏或大豆过敏请对应选择');
    if (allergies.length) safety.push('已标记过敏原：' + allergies.filter(a => !/乳糖/.test(a)).join('、') + '（如有请核对配料；' + (lactose ? '乳糖不耐' : '过敏') + '严重或出现呼吸困难立即就医）');
    if (feel === 'period' || cx.periodEarly || cx.periodSevere) safety.push('经期优先温热熟食，搭配红肉/动物血/菠菜等含铁食物 + 维C水果；避免同餐浓茶咖啡影响铁吸收');
    safety.push('鸡蛋、肉类务必彻底加热熟透；生熟砧板分开；出现过敏反应（皮疹、嘴肿、呼吸困难）立即停止并就医');
    safety.push('减脂不靠极端节食：保证蛋白质和蔬菜，若头晕乏力请恢复正常饮食；有慢病/孕期饮食请遵医嘱');

    const plan = {
      module: 'meals', icon: 'meal', color: '#C09358',
      title, conclusion: title, cardConclusion: title,
      cardReason: reasons[0] || '',
      reasons, tasks,
      keyPrompts: ['少油是多少？约 1 平勺（5g）或喷油 2 下', '没有某样食材怎么换？同类替换：西红柿↔番茄，鸡胸肉↔瘦肉/豆腐', '怎么判断熟透？鸡蛋凝固、肉类中心无血色'],
      examples: [`${dishName}：${steps.join(' → ')}`],
      safetyTips: safety,
      alternatives: [
        { title: '更快的汤版（8 分钟）', desc: '改成汤菜一锅出，少洗一个锅。', tips: [{ title: dishName.includes('番茄') || ingredientsList.includes('西红柿') ? '番茄蛋汤 + 主食' : '一锅煮', durationOrAmount: '8 分钟', keyPoint: '水开下食材煮熟，少油少盐' }] },
        { title: lactose ? '无乳糖高蛋白版' : '加一份蔬菜版', desc: lactose ? '蛋白质再加一个水煮蛋或豆腐，饮品换无乳糖豆浆/燕麦奶。' : '多一份白灼青菜，增加饱腹感。', tips: [{ title: lactose ? '无乳糖替换' : '加蔬菜', durationOrAmount: '2 分钟', keyPoint: lactose ? '避开牛奶/奶油，选无糖豆浆/燕麦奶' : '白灼青菜淋少许酱油' }] },
      ],
      details: [
        { heading: '🛒 食材清单', items: ingredientsList.map(i => `${i} · ${people > 1 ? people + ' 人份' : '1 人份'}`).concat(lactose ? ['饮品平替：无糖豆浆 / 燕麦奶 / 无乳糖牛奶'] : []) },
        { heading: '🍳 做法步骤（' + minutes + ' 分钟）', items: steps.map((st, i) => `${i + 1}. ${st}`) },
        { heading: '📊 热量与蛋白质估算', items: [`一餐约 ${kcal + sideKcal} 千卡（菜约 ${kcal} 千卡 + 主食约 110 千卡）`, `蛋白质约 ${protein}g，${goal === 'muscle' ? '增肌期可加一个鸡蛋/一杯无糖豆浆' : goal === 'fatLoss' ? '减脂期保证蛋白质摄入，主食半碗' : '按饱腹感调整主食'}`, '估算为常见家常做法，油量和份量不同会略有差异'] },
        { heading: '🥛 过敏原与平替', items: (swapLines.length ? swapLines : ['本方案未涉及已标记的过敏原；开火前核对配料表']).concat(['出现皮疹、嘴唇/喉咙肿胀或呼吸困难，立即停食并就医']) },
      ],
      metrics: { items: [{ label: '时长', value: `${minutes} 分钟` }, { label: '热量', value: `约 ${kcal + sideKcal} 千卡` }, { label: '蛋白质', value: `约 ${protein}g` }, { label: '乳制品', value: lactose ? '已排除 · 有平替' : '按需' }], dailyTarget: tasks.length, unit: '项任务', track: 'tasks' },
      visualization: { type: 'tasks', title: '做饭步骤打卡与近 7 天三餐记录', note: '勾选步骤、记录三餐，首页同步' },
      recordFields: { placeholder: `如：做了${dishName}，约 ${kcal + sideKcal} 千卡，${lactose ? '未吃乳制品，' : ''}体感…` },
      userGoal: pr.raw || title,
      parsed: pr,
    };
    return plan;
  }

  function _shiftHHMM(hhmm, deltaMin) {
    const [h, m] = String(hhmm || '23:00').split(':').map(Number);
    let total = ((h || 0) * 60 + (m || 0) + deltaMin) % 1440;
    if (total < 0) total += 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }
  function buildEngineSleepPlan(parsed, ctx, state, opts) {
    const cx = ctx || ContextResolver(state || {});
    const pr = parsed || {};
    const base = buildSleepPlan(state.sleep || {}, state);
    const hours = pr.hours != null ? pr.hours : cx.sleepHours;
    const lowSleep = !!(pr.lowSleep || (hours != null && hours < 6) || cx.sleepLow);
    const caffeine = !!pr.caffeine;
    const overwork = !!pr.overwork;
    const insomnia = !!pr.insomnia;
    const tired = !!pr.tired;
    const reasons = [];
    let advance = 0;
    if (lowSleep) advance = (hours != null && hours <= 5) ? 60 : 45;
    else if (cx.sleepLow) advance = base.advancedMinutes || 45;
    else if (caffeine || overwork) advance = 20;
    if (cx.periodEarly || cx.periodSevere) {
      const pAdv = cx.pain >= 6 ? 45 : 30;
      if (pAdv > advance) advance = pAdv;
      reasons.push(`生理期第 ${cx.cycleDay || 1} 天${cx.pain >= 6 ? ' · 痛经 ' + cx.pain + '/10' : ''} → 今晚提前 ${pAdv} 分钟上床，注意腰腹保暖与热敷`);
    }
    let bedTime = base.bedTime;
    if (advance && !(cx.sleepLow && base.advancedMinutes)) bedTime = _shiftHHMM(base.bedTime, -advance);
    else if (advance && base.advancedMinutes < advance) bedTime = _shiftHHMM(base.bedTime, -(advance - base.advancedMinutes));
    const blockStart = _shiftHHMM(bedTime, -30);
    const hText = hours != null ? hours + ' 小时' : '不足 6 小时';

    const title = lowSleep
      ? `睡眠修复：昨晚 ${hText} → 午休 20 分钟 + 今晚 ${bedTime} 上床（提前 ${advance || 45} 分钟）`
      : caffeine ? `咖啡因影响入睡：下午 2 点后停咖啡因 + 睡前物理降温 + 4-7-8 呼吸（今晚 ${bedTime} 上床）`
      : overwork ? `加班后大脑停不下来：Brain dump + 物理降温 + 4-7-8 呼吸（今晚 ${bedTime} 上床）`
      : `今晚 ${bedTime} 上床：30 分钟降刺激流程 + 4-7-8 呼吸`;
    if (lowSleep) { reasons.push(`昨晚睡了 ${hText}（<6h）→ 中午补觉 20 分钟，今晚提前 ${advance || 45} 分钟到 ${bedTime} 上床`); }
    if (caffeine) reasons.push('咖啡因半衰期约 5 小时：下午 2 点后不再喝咖啡/浓茶/奶茶，睡前用温水淋浴/泡脚做物理降温');
    if (overwork) reasons.push('加班/思绪停不下来 → 睡前写 Brain dump 把待办清空，再做降温与 4-7-8 呼吸');
    if (tired && !lowSleep) reasons.push('今天很困 → 优先保证今晚入睡时间和午间短暂闭目');
    if (insomnia) reasons.push('躺下 20 分钟睡不着就离床，做点无聊的事有困意再回床');
    reasons.push(`今晚建议 ${bedTime} 上床（比原计划提前 ${advance || 0} 分钟），睡前 30 分钟从 ${blockStart} 开始降刺激`);
    reasons.splice(4);

    const tasks = [];
    if (lowSleep) {
      tasks.push({ title: '中午补觉 20 分钟', desc: '13:00 前找安静处闭眼小睡，定 20 分钟闹钟，不超过 30 分钟；下午 3 点后不再补睡', amountOrDuration: '20 分钟', tips: '只进浅睡，醒来更清醒；别睡超过 30 分钟', alternatives: ['没条件躺下：闭目养神 15 分钟 + 深呼吸'] });
    } else {
      tasks.push({ title: '固定起床时间并见光', desc: '按固定时间起床，拉开窗帘或出门晒 5~10 分钟太阳，帮助生物钟稳定', amountOrDuration: '5~10 分钟', tips: '周末也别相差超过 1 小时', alternatives: ['阳台站一会儿也行'] });
    }
    if (caffeine) {
      tasks.push({ title: '下午 2 点后停咖啡因', desc: '咖啡、浓茶、奶茶、能量饮料都算；今天下午和晚上只喝温水，睡前 2 小时少喝水', amountOrDuration: '今天下午起', tips: '咖啡因半衰期约 5 小时，下午喝会推迟入睡', alternatives: ['想喝点味道：温的无咖啡因花草茶'] });
    } else {
      tasks.push({ title: '咖啡因截止时间：14:00', desc: '下午 2 点后不喝咖啡、浓茶和奶茶；今天总咖啡因尽量不超过 2 杯', amountOrDuration: '今天下午起', tips: '奶茶和能量饮料也含咖啡因', alternatives: ['改喝温水或淡花草茶'] });
    }
    tasks.push({ title: '睡前物理降温', desc: '睡前 1 小时洗温水澡或泡脚 10 分钟（40℃左右），泡完擦干；卧室通风，温度调到 18~20℃', amountOrDuration: '10 分钟', tips: '体温下降会自然产生困意；别用太烫的水', alternatives: ['没时间泡脚：温水冲脚 3 分钟 + 开窗通风'] });
    if (overwork) {
      tasks.push({ title: 'Brain dump：清空大脑', desc: '拿纸或备忘录写下明天要做的 3 件事和所有惦记的事，写完合上本子，告诉自己“明天再处理”', amountOrDuration: '15 分钟', tips: '只写不解决，写出来大脑就不用一直记着', alternatives: ['只写最重要的 3 条，每条一句话'] });
    } else {
      tasks.push({ title: '写下明天 3 件事', desc: '把明天要做的 3 件事写在纸上，清空脑内待办，减少躺下后反刍', amountOrDuration: '5 分钟', tips: '只列 3 条，不展开计划', alternatives: ['口述给手机备忘录'] });
    }
    tasks.push({ title: '4-7-8 呼吸放松', desc: '鼻吸 4 秒 → 屏息 7 秒 → 用嘴缓慢呼气 8 秒，做 4~6 轮；心跳慢下来后关灯', amountOrDuration: '5 分钟', tips: '呼气比吸气长；头晕就恢复自然呼吸', alternatives: ['吸气 4 秒、呼气 6 秒，做 10 轮'] });
    tasks.push({ title: `今晚 ${bedTime} 上床`, desc: `从 ${blockStart} 开始降刺激：调暗灯光、手机放远充电，到 ${bedTime} 就上床；睡不着也先躺下闭眼`, amountOrDuration: `${bedTime} 上床`, tips: `目标起床 ${base.wakeTime || '07:15'}；手机别放枕边`, alternatives: [`提前到 ${_shiftHHMM(bedTime, -15)} 上床`] });

    const safety = [];
    if (lowSleep) safety.push('昨晚不足 6 小时：今晚别用酒精助眠，也别靠大量咖啡因硬撑；午休不超过 30 分钟');
    if (caffeine) safety.push('咖啡因下午 2 点后停用；心慌、手抖、失眠时别再喝咖啡/浓茶/能量饮料');
    if (overwork) safety.push('加班后先 Brain dump + 降温 + 呼吸，不要用刷手机“放松”，蓝光会让大脑更兴奋');
    if (insomnia) safety.push('躺下 20 分钟仍清醒就起身到昏暗处做无聊的事，有困意再回床；不要反复看时间');
    safety.push('不要自行长期服用褪黑素/安眠药；长期失眠、打鼾憋醒、白天严重嗜睡或情绪持续低落，请到睡眠科/心理科就诊');

    const plan = {
      module: 'sleep', icon: 'sleep', color: '#7E6FA8',
      title, conclusion: title, cardConclusion: title,
      cardReason: reasons[0] || '',
      reasons, tasks,
      keyPrompts: ['下午 2 点后我还能喝什么？→ 温水、无咖啡因花草茶', '泡脚/淋浴水温多少？→ 约 40℃，10 分钟，泡完擦干', '4-7-8 呼吸怎么做？→ 吸 4 秒、屏 7 秒、呼 8 秒，4~6 轮'],
      examples: [lowSleep ? `昨晚只睡 ${hText}：今天午休 20 分钟 + 今晚 ${bedTime} 上床` : `今晚 ${blockStart} 开始降刺激，${bedTime} 上床`],
      safetyTips: safety,
      alternatives: [
        { title: '没条件午休版', desc: '中午闭目养神 15 分钟，晚上提前 45 分钟上床。', tips: [{ title: '闭目养神', durationOrAmount: '15 分钟', keyPoint: '找安静处闭眼深呼吸，不刷手机' }] },
        { title: '睡前 15 分钟极简版', desc: '时间很晚时只做降温 + 4-7-8 呼吸，直接上床。', tips: [{ title: '温水冲脚 3 分钟', durationOrAmount: '3 分钟', keyPoint: '擦干保暖' }, { title: '4-7-8 呼吸 4 轮', durationOrAmount: '3 分钟', keyPoint: '吸 4 屏 7 呼 8' }] },
      ],
      details: [
        { heading: '🌙 今晚安排', items: [`${blockStart} 开始降刺激 → ${bedTime} 上床 → ${base.wakeTime || '07:15'} 起床`, lowSleep ? `午休：13:00 前 20 分钟（不超过 30 分钟，下午 3 点后不睡）` : '白天：固定起床时间 + 见光', caffeine ? '咖啡因：下午 2 点后停止' : '咖啡因：尽量 14:00 前', overwork ? '大脑清空：睡前 Brain dump 写 3 件明天的事' : '睡前写下明天 3 件事'] },
        { heading: '🫁 4-7-8 呼吸步骤', items: ['舌尖轻抵上颚，用鼻子吸气 4 秒', '屏住呼吸 7 秒', '嘴巴缓慢呼气 8 秒', '重复 4~6 轮；头晕就恢复自然呼吸'] },
        { heading: '☕ 咖啡因与降温要点', items: ['咖啡因半衰期约 5 小时，下午 2 点后别喝咖啡、浓茶、奶茶、能量饮料', '睡前 1 小时温水淋浴/泡脚 10 分钟，卧室保持 18~20℃ 微凉', '下午和晚上只喝温水，睡前 2 小时少喝水'] },
      ],
      metrics: { items: [{ label: '昨晚睡眠', value: hours != null ? `${hours} 小时` : '未记录' }, { label: '今晚入睡', value: bedTime }, { label: '午休', value: lowSleep ? '20 分钟' : '按需 ≤30 分钟' }, { label: '方法', value: overwork ? 'Brain dump + 降温 + 呼吸' : caffeine ? '物理降温 + 4-7-8' : '规律作息 + 呼吸' }], dailyTarget: tasks.length, unit: '项', track: 'tasks' },
      visualization: { type: 'tasks', title: '今晚睡前步骤与近 7 天睡眠时长', note: '勾选完成，7 天睡眠图表自动更新' },
      recordFields: { placeholder: `如：今晚 ${bedTime} 上床，泡脚 10 分钟，做了 5 轮 4-7-8 呼吸…` },
      userGoal: pr.raw || title,
      parsed: pr,
    };
    return plan;
  }

  function buildEnginePeriodPlan(parsed, ctx, state, opts) {
    const cx = ctx || ContextResolver(state || {});
    const pr = parsed || {};
    const day = pr.day != null ? pr.day : (cx.cycleDay != null ? cx.cycleDay : null);
    const pain = pr.pain != null ? pr.pain : (cx.pain || 0);
    const phase = day != null ? phaseOf(day) : { key: 'unknown', label: '未记录周期', hint: '记录上次经期开始日可得到阶段建议' };
    const early = day != null && day <= 2;
    const severe = early || pain >= 6 || pr.severe;
    const reasons = [];
    const dayText = day != null ? `周期第 ${day} 天（${phase.label}）` : '未记录周期起点';
    let title, tasks, safety, alts, metrics, keyPrompts, examples;

    if (severe) {
      title = `经期第 1~2 天 · 痛经 ${pain}/10：垫上舒缓（RPE≤4、无跳跃）+ 温热补铁 + 今晚提前睡`;
      if (early) reasons.push(`周期第 ${day} 天（经期第 1~2 天）→ 健身改为垫上舒缓、RPE≤4、无跳跃/倒立/腹部挤压`);
      if (pain >= 6) reasons.push(`痛经评分 ${pain}/10（≥6）→ 优先热敷、休息与就医边界，不安排高强度`);
      reasons.push('饮食选温热补铁（牛肉/鸭血/菠菜）+ 维C水果；避免同餐浓茶咖啡影响铁吸收');
      reasons.push('今晚提前 30 分钟上床，给情绪和身体留恢复时间');
      tasks = [
        { title: '热敷小腹 15 分钟', desc: '热水袋/暖宝宝隔一层衣服敷下腹或腰骶部，温度约 40~45℃，避免低温烫伤', amountOrDuration: '15 分钟', tips: '敷的时候靠着休息、慢呼吸；皮肤感觉发烫就拿开', alternatives: ['没有热水袋：喝温水 + 暖宝宝隔着衣服贴'] },
        { title: '垫上舒缓 10 分钟（RPE≤4）', desc: '猫牛式 8 次 → 婴儿式 45 秒 → 腹式呼吸（吸 4 秒呼 6 秒）2 分钟；全程无跳跃、不倒立、不挤压腹部', amountOrDuration: '10 分钟', tips: '动作放慢，不憋气；疼痛加重就停下来只做呼吸', alternatives: ['只做腹式呼吸 3 分钟 + 仰卧抱膝轻柔摇摆'] },
        { title: '温热补铁餐', desc: '瘦牛肉 80~100g 或鸭血/猪肝适量 + 菠菜/西兰花 + 维C水果（橙子/猕猴桃）；温热熟食，少生冷', amountOrDuration: '一餐', tips: '浓茶和咖啡与补铁餐间隔 1~2 小时以上；经期不喝酒', alternatives: ['素食：豆腐 + 深绿叶菜 + 维C水果（补铁效率较低，可咨询医生是否补铁剂）'] },
        { title: '情绪与休息安排', desc: `今晚比平时提前 30 分钟上床（约 ${_shiftHHMM(buildSleepPlan(state.sleep || {}, state).bedTime, -30)}）；减少高强度工作和长时间站立`, amountOrDuration: '30 分钟提前量', tips: '允许自己慢一点；热敷或热水淋浴也能缓解紧张', alternatives: ['中午闭目养神 15 分钟'] },
        { title: '记录疼痛与经量', desc: '在下方记录今日疼痛评分（0~10）和经量变化；若≥7 分或持续加重，记下用药与时间', amountOrDuration: '1 分钟', tips: '就医时能提供有用信息', alternatives: ['只记一个疼痛评分'] },
      ];
      safety = [
        '经期第 1~2 天或痛经≥6 分：禁止跳跃、HIIT、大重量负重和倒立；本方案运动强度上限 RPE≤4',
        '热敷水温/温度约 40~45℃，隔衣使用；感觉皮肤刺痛或起泡立即停止（避免低温烫伤）',
        '止痛药（如布洛芬）按说明书或医嘱使用，胃溃疡、哮喘、孕期或正在服抗凝药者先咨询医生；不要空腹吃',
        '疼痛评分≥7、持续加重、止痛药无效、经量异常暴增或伴晕厥/发热，请及时就医妇科',
      ];
      alts = [
        { title: '痛经很重只做 2 件事', desc: '今天只热敷 + 早点睡，其他都放掉。', tips: [{ title: '热敷 + 温水', durationOrAmount: '20 分钟', keyPoint: '热水袋隔衣敷小腹，喝温水' }] },
        { title: '轻量活动版（第 3 天后）', desc: '疼痛缓解后再加 10 分钟轻柔散步。', tips: [{ title: '室内慢走', durationOrAmount: '10 分钟', keyPoint: '能正常说话的速度，不追步数' }] },
      ];
      metrics = { items: [{ label: '周期', value: day != null ? `第 ${day} 天` : '经期' }, { label: '疼痛评分', value: `${pain}/10` }, { label: '运动强度', value: 'RPE≤4 · 无跳跃' }, { label: '饮食', value: '温热补铁' }, { label: '入睡', value: '提前 30 分钟' }], dailyTarget: 5, unit: '项任务', track: 'tasks' };
      keyPrompts = ['热敷多久？→ 15 分钟，隔衣 40~45℃', '今天能动吗？→ 只做垫上舒缓，RPE≤4，无跳跃', '补铁餐避开什么？→ 同餐浓茶、咖啡、酒精', '什么时候就医？→ 疼痛≥7 分/持续加重/止痛药无效/经量暴增'];
      examples = ['早餐：小米粥 + 蒸蛋；午餐：番茄牛肉汤面 + 菠菜；下午：热敷 15 分钟 + 猫牛式/婴儿式 10 分钟；晚上提前 30 分钟睡'];
    } else {
      if (day != null && day <= 5) {
        title = `经期第 ${day} 天（${phase.label}）：温和活动 + 温热补铁 + 规律作息`;
        reasons.push(`周期第 ${day} 天（经期）→ 疼痛评分 ${pain}/10 未达高强度，安排温和散步/拉伸 + 温热饮食`);
        tasks = [
          { title: '温和活动 10~15 分钟', desc: '室内散步或垫上拉伸（猫牛式、婴儿式），以能正常说话为度，不跳跃、不憋气', amountOrDuration: '10~15 分钟', tips: '量多或不适就改成只拉伸/热敷', alternatives: ['只做 5 分钟腹式呼吸'] },
          { title: '温热补铁饮食', desc: '瘦牛肉/鸭血/菠菜 + 维C水果；少生冷、少酒精，浓茶咖啡与正餐错开', amountOrDuration: '一餐', tips: '温热好消化为主', alternatives: ['红枣小米粥 + 蒸蛋（铁较少，注意日常蛋白）'] },
          { title: '热敷与保暖', desc: '下腹或腰骶部隔衣热敷 10~15 分钟，注意腰腹和脚踝保暖', amountOrDuration: '10~15 分钟', tips: '40~45℃，避免烫伤', alternatives: ['温水泡脚 10 分钟'] },
          { title: '按时休息', desc: '今晚按计划时间早一点睡，不熬夜；记录疼痛评分与经量', amountOrDuration: '1 分钟记录', tips: '疼痛≥6 分按痛经方案处理', alternatives: ['只记一句体感'] },
        ];
        safety = ['经期避免跳跃、HIIT、倒立和大重量负重；以 RPE≤4 的舒缓活动为主', '热敷温度约 40~45℃，隔衣使用避免烫伤；不盆浴不游泳', '疼痛≥6 分、止痛药无效、经量暴增或头晕乏力请及时就医；止痛药按说明书或医嘱使用'];
        alts = [{ title: '更轻 5 分钟版', desc: '只做腹式呼吸 + 猫牛式。', tips: [{ title: '呼吸 + 猫牛式', durationOrAmount: '5 分钟', keyPoint: '缓慢不憋气' }] }, { title: '休息优先版', desc: '难受就只热敷和早睡。', tips: [{ title: '热敷 + 早睡', durationOrAmount: '15 分钟', keyPoint: '隔衣热敷下腹' }] }];
      } else if (phase.key === 'follicular') {
        title = `卵泡期（第 ${day != null ? day : '?'} 天）：精力回升，可逐步加量训练 + 补铁蛋白`;
        reasons.push(`周期第 ${day != null ? day : '?'} 天 · 卵泡期 → 精力回升，适合规律训练与补铁蛋白`);
        tasks = [
          { title: '中等强度训练 20~30 分钟', desc: '快走、慢跑、力量训练任选，RPE 5~6；循序渐进加量', amountOrDuration: '20~30 分钟', tips: '先热身 5 分钟，别一上来就高强度', alternatives: ['15 分钟全身激活'] },
          { title: '蛋白质与铁补充', desc: '一掌心蛋白（鱼/蛋/瘦肉/豆制品）+ 深绿叶菜 + 维C水果', amountOrDuration: '每餐', tips: '经期后注意补铁恢复', alternatives: ['加一份豆腐或鸡蛋'] },
          { title: '规律睡眠', desc: '固定上床和起床时间，今晚按时睡，保证 7~8 小时', amountOrDuration: '今晚', tips: '睡眠不足时降为舒缓活动', alternatives: ['提前 20 分钟上床'] },
        ];
        safety = ['虽状态回升，但经期刚结束先从 80% 强度开始，出现头晕或腹痛立即停止', '如经量多或贫血史，补铁请遵医嘱，不要自行大量补铁剂'];
        alts = [{ title: '轻量起步版', desc: '先 15 分钟快走 + 拉伸。', tips: [{ title: '快走 15 分钟', durationOrAmount: '15 分钟', keyPoint: 'RPE 5，能说话' }] }, { title: '居家力量版', desc: '无器械深蹲/臀桥/平板各 2 组。', tips: [{ title: '3 个动作', durationOrAmount: '15 分钟', keyPoint: '各 2 组，组间休息 45 秒' }] }];
      } else if (phase.key === 'ovulation') {
        title = `排卵期（第 ${day != null ? day : '?'} 天）：状态较好，可安排中高强度但注意关节稳定`;
        reasons.push(`周期第 ${day != null ? day : '?'} 天 · 排卵期 → 状态较好，可中高强度，注意热身与补水`);
        tasks = [
          { title: '中高强度训练 25~30 分钟', desc: '力量训练或有氧间歇，RPE 6~7；充分热身保护膝踝', amountOrDuration: '25~30 分钟', tips: '动作质量优先，出现疼痛降阶', alternatives: ['20 分钟快走/瑜伽'] },
          { title: '补水与蛋白', desc: '训练前后分次喝水；每餐一掌心蛋白 + 蔬菜', amountOrDuration: '全天', tips: '出汗多可补电解质', alternatives: ['训练后喝一杯无糖豆浆/牛奶（乳糖不耐换无乳糖）'] },
          { title: '记录体感与周期', desc: '记录今天精力、体温或分泌物变化，帮助了解自己的周期', amountOrDuration: '1 分钟', tips: '不用于诊断，只是自我观察', alternatives: ['只记精力 1~5 分'] },
        ];
        safety = ['排卵期可有单侧轻微下腹坠胀，若突然剧烈腹痛请及时就医', '训练注意关节稳定和补水，别在疲劳时硬上强度'];
        alts = [{ title: '轻量版', desc: '改成 20 分钟瑜伽/快走。', tips: [{ title: '瑜伽 20 分钟', durationOrAmount: '20 分钟', keyPoint: '配合呼吸，不硬压' }] }, { title: '力量版', desc: '无器械下肢 + 核心 3 组。', tips: [{ title: '深蹲/臀桥/死虫', durationOrAmount: '各 3 组', keyPoint: '动作标准优先' }] }];
      } else {
        title = `黄体后期（第 ${day != null ? day : '?'} 天）：易水肿烦躁，减盐补镁 + 温和运动 + 早睡`;
        reasons.push(`周期第 ${day != null ? day : '?'} 天 · 黄体期 → 易水肿/烦躁，减盐补镁、温和运动、提前休息`);
        tasks = [
          { title: '温和运动 15~20 分钟', desc: '快走、瑜伽或拉伸，RPE 4~5；不强行上高强度', amountOrDuration: '15~20 分钟', tips: '能正常说话的速度即可', alternatives: ['10 分钟拉伸'] },
          { title: '减盐 + 补镁', desc: '少外卖重口味和腌制食品；吃深绿叶菜、坚果一小把、香蕉/燕麦', amountOrDuration: '全天', tips: '少盐能减轻水肿和乳房胀痛', alternatives: ['无糖酸奶/豆浆 + 香蕉'] },
          { title: '减少咖啡因、提前睡', desc: '下午 2 点后不喝咖啡浓茶；今晚提前 20~30 分钟上床', amountOrDuration: '今晚', tips: '睡前 30 分钟放下手机', alternatives: ['睡前泡脚 10 分钟'] },
        ];
        safety = ['黄体期情绪波动和乳房胀痛较常见，持续加重或影响生活请咨询医生', '若月经推迟且伴随明显腹痛、异常出血，请及时就医'];
        alts = [{ title: '轻松版', desc: '只做 10 分钟拉伸 + 早睡。', tips: [{ title: '拉伸 10 分钟', durationOrAmount: '10 分钟', keyPoint: '肩颈、腰背、腿后侧' }] }, { title: '舒缓饮食版', desc: '清淡少盐，晚餐减少汤水。', tips: [{ title: '晚餐减盐', durationOrAmount: '一餐', keyPoint: '少酱料和腌制品' }] }];
      }
      metrics = { items: [{ label: '周期', value: day != null ? `第 ${day} 天` : '未记录' }, { label: '阶段', value: phase.label }, { label: '疼痛评分', value: `${pain}/10` }, { label: '运动强度', value: severe ? 'RPE≤4' : '按阶段调整' }], dailyTarget: tasks.length, unit: '项任务', track: 'tasks' };
      keyPrompts = ['今天适合什么强度？→ 按周期阶段和疼痛评分调整，疼就停', '补铁怎么吃？→ 红肉/鸭血/菠菜 + 维C水果，错开浓茶咖啡', '什么时候就医？→ 疼痛≥7、经量暴增、头晕晕厥'];
      examples = ['经期：热敷 15 分钟 + 猫牛式 6 分钟 + 牛肉菠菜汤面；黄体期：快走 15 分钟 + 少盐晚餐 + 提前 20 分钟睡'];
    }

    if (pr.feedback && pr.feedback.raw) reasons.unshift(`已按你的微调「${pr.feedback.raw}」重算：${(pr.feedback.summary || []).join('、') || '调整护理方案'}`);
    reasons.splice(4);
    const details = [
      { heading: '🌸 周期与症状', items: [`${dayText}`, `疼痛评分：${pain}/10`, severe ? '判定：经期第 1~2 天或痛经≥6 → 启动经期舒缓硬规则' : '判定：按当前阶段安排'] },
      { heading: '🧭 今日任务与做法', items: tasks.map(t => `${t.title}（${t.amountOrDuration}）：${t.desc}`) },
      { heading: '⚠️ 安全与就医边界', items: safety.concat(['本模块仅作日常护理参考，不替代医生诊断与处方']) },
    ];
    const plan = {
      module: 'period', icon: 'heart', color: '#B4657A',
      title, conclusion: title, cardConclusion: title,
      cardReason: reasons[0] || '',
      reasons, tasks, keyPrompts, examples, safetyTips: safety, alternatives: alts,
      details, metrics,
      visualization: { type: 'tasks', title: '今日护理打卡与周期记录', note: '勾选任务、记录疼痛评分，周期地图与首页同步' },
      recordFields: { placeholder: `如：周期第 ${day != null ? day : '?'} 天，疼痛 ${pain}/10，热敷 15 分钟，${severe ? '只做垫上舒缓' : '完成温和活动'}…` },
      userGoal: pr.raw || title,
      parsed: pr,
    };
    return plan;
  }

  function PlanGenerator(module, parsed, ctx, state, opts) {
    const o = opts || {};
    if (module === 'lesson' || module === 'prepare_lesson') return buildEngineLessonPlan(parsed, ctx, state, o);
    if (module === 'fitness') return buildEngineFitnessPlan(parsed, ctx, state, o);
    if (module === 'meals') return buildEngineMealsPlan(parsed, ctx, state, o);
    if (module === 'sleep') return buildEngineSleepPlan(parsed, ctx, state, o);
    if (module === 'period') return buildEnginePeriodPlan(parsed, ctx, state, o);
    if (module === 'custom') {
      if (o.occupationId && o.moduleId) {
        let inputs = o.inputs || {};
        if (o.moduleId === 'prepare_lesson' && parsed && parsed.lessonInputs) inputs = parsed.lessonInputs;
        const res = generateOccupationModulePlan(o.occupationId, o.moduleId, inputs);
        if (res && res.plan) return res.plan;
      }
      return buildCustomModulePlan({
        name: o.name || '我的模块', category: o.category || 'auto',
        extra: o.extra !== undefined ? o.extra : '',
        userGoal: o.userGoal || (parsed && parsed.raw) || o.name || '我的模块',
        prompts: o.prompts,
      });
    }
    return null;
  }

  function generateLocal(module, demandText, opts, state) {
    const st = state || {};
    const o = opts || {};
    const ctx = o.ctx || ContextResolver(st);
    const parsed = o.parsed || IntentParser(module, demandText || '', o.fields || {}, st, ctx);
    const rawPlan = PlanGenerator(module, parsed, ctx, st, o);
    if (!rawPlan) return null;
    const fallback = o.fallback || rawPlan;
    const plan = normalizeEnginePlan(rawPlan, module, parsed, ctx, fallback);
    return { ctx, parsed, plan };
  }

  /* ---------- 6. DeepSeek：严格 JSON（8 秒超时；失败由调用方回退本地） ---------- */
  function _rulePromptFor(module, parsed) {
    const pr = parsed || {};
    const base = '硬性要求：tasks 3~6 条，每条含 title/desc/amountOrDuration/tips/alternatives，必须是具体可执行的动作/步骤/组次/话术，不能复读用户原话，不能空壳或通用废话；reasons 2~4 条必须引用具体参数与上下文；keyPrompts 2~4 条；examples 1~3 条；safetyTips 至少 1 条具体禁忌与边界；alternatives 2 个同受众不同版本；metrics.items 2~5 项；recordFields.placeholder 具体；禁止出现「通用学科」「通用年级」「本节课课题」「易混点与实际应用」等占位词；禁止「注意坚持/多运动/均衡饮食/早点睡」这类空话。';
    if (module === 'lesson') {
      const grade = String(pr.grade || '');
      if (/幼儿园|学前|小班|中班|大班/.test(grade)) return base + '【学段硬约束·幼儿园】必须游戏化、实物化、故事化（积木/水果/手指/图片/小篮子）；严禁 45 分钟、自学教材、书面刷题、大量抽象算式训练、讲练结合先讲核心；总时长 15~20 分钟且不超过 25 分钟；tasks 恰好 4~5 个短环节，每个 3~5 分钟（含律动/互动/手指谣），作业为亲子小游戏；conclusion 含「幼儿园中班·课题（15 分钟游戏化）」。';
      if (/小学低年级|[一二]年级/.test(grade)) return base + '【学段硬约束·小学低年级】具体情境 + 动手操作 + 口头表达，少书面；总时长 25~30 分钟；tasks 4 个环节；不得出现 45 分钟或幼儿园内容。';
      if (/小学|初中|初[一二三]|[七八九]年级/.test(grade)) return base + '【学段约束】小学高年级/初中：40~45 分钟，可按导入—新授—互动—练习—小结并分层作业；输出必须含目标、重难点、流程每环节名称+时长+教具/活动/例题/提问话术、板书/PPT要点、课堂练习与分层作业、常见误区、用嗓/课堂管理注意。';
      return base + '【学段约束】高中/大学成人：45 分钟，以案例、讨论、项目实践为主，减少单向灌输。';
    }
    if (module === 'fitness') {
      let extra = '健身规则：说明局部减脂不存在（瘦肚子=全身减脂+核心塑形）；给动作组次/要点/替代动作/禁忌；新手无器械低冲击；腰颈膝痛/疲劳/经期自动降强度。';
      if (pr.gentle) extra += '【当前为舒缓模式】tasks 只能是垫上舒缓/拉伸/呼吸，RPE≤4，无跳跃（不得出现开合跳、波比、高抬腿、登山跑、HIIT、冲刺），conclusion 必须标注「舒缓」或「恢复」。';
      if (pr.aimedBelly) extra += '方案必须明确写出「局部减脂不存在」并解释靠全身热量缺口+核心+有氧。';
      return base + extra;
    }
    if (module === 'meals') {
      let extra = '饮食规则：按目标给热量蛋白范围；现有食材优先不要求先买菜；10 分钟快手；给食材、步骤、热量蛋白、过敏原提示。';
      if (pr.lactose || (pr.allergies || []).some(a => /乳糖/.test(String(a)))) extra += '【乳糖不耐硬约束】所有菜谱/步骤/推荐不得出现喝牛奶、酸奶、奶酪、黄油、奶油、芝士；必须给出平替（无乳糖牛奶/无糖豆浆/燕麦奶）与避开清单；不能推荐牛奶燕麦等乳制品菜。';
      if ((pr.allergies || []).length) extra += ' 必须排除过敏原：' + pr.allergies.join('、') + '，并给平替。';
      return base + extra;
    }
    if (module === 'sleep') {
      let extra = '睡眠规则：禁止只说“早点睡”；<6h 必须午休 20 分钟 + 今晚提前上床；咖啡因影响必须物理降温（温水淋浴/泡脚）+4-7-8 呼吸；加班大脑兴奋必须 Brain dump + 降温 + 4-7-8 呼吸。';
      return base + extra;
    }
    if (module === 'period') {
      let extra = '生理期规则：按阶段给舒缓动作/温热补铁饮食/情绪休息提示/就医边界；若第1~2天或痛经≥6，运动必须 RPE≤4、垫上舒缓、无跳跃/倒立/大重量，并在 safetyTips 显式展示，写明就医条件和止痛药遵医嘱。';
      return base + extra;
    }
    if (pr.domain === 'lawyer') return base + '法律规则：只给检索式、官方数据库入口、笔记模板、核验提示；严禁伪造法条编号/条文/判例结论；必须提示不替代正式法律意见、以官方现行文本为准、注意保密。';
    if (pr.domain === 'researcher' || pr.domain === 'student') return base + '学生/科研规则：只给检索式、知网/Google Scholar/arXiv/PubMed 入口、阅读与笔记计划/提纲；严禁编造具体论文题目、作者、DOI、影响因子或法条；提示以原文与官方来源为准。';
    if (pr.domain === 'teacher') return base + '老师规则：给出具体教学/课堂管理步骤与话术，结合学段与场景。';
    return base + '自适应用户的具体对象/场景/约束，给出具体步骤、示例、禁忌与记录方式；宠物必须区分物种（仓鼠/猫/狗等），禁止错用食物或照护方法。';
  }

  async function generateWithAI(arg) {
    const { module, demandText, parsed, ctx, localPlan, aiConfig, timeoutMs } = arg || {};
    const cfg = aiConfig || {};
    if (!cfg.apiKey) return { ok: false, error: 'no-key' };
    if (typeof fetch !== 'function') return { ok: false, error: 'no-fetch' };
    const endpoint = String(cfg.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '') + '/chat/completions';
    const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = setTimeout(() => { try { if (controller) controller.abort(); } catch (_) {} }, timeoutMs || 8000);
    let ctxSummary = null;
    if (ctx) {
      ctxSummary = {
        occupation: ctx.occupationName, hour: ctx.hour, sleepHours: ctx.sleepHours, sleepLow: ctx.sleepLow, sleepy: ctx.sleepy,
        allergies: ctx.allergies, lactose: ctx.lactose,
        weather: { temp: ctx.temperature, summary: ctx.weatherSummary, rainy: ctx.rainy, cold: ctx.cold },
        workoutDone: ctx.workoutDone, highIntensityYesterday: ctx.highIntensityYesterday, recentCompletionRate: ctx.recentCompletionRate,
        recentFeedback: ctx.feedback ? ctx.feedback(module).slice(-5) : [],
      };
      if (cfg.includePeriod) ctxSummary.period = { cycleDay: ctx.cycleDay, pain: ctx.pain, periodEarly: ctx.periodEarly, periodSevere: ctx.periodSevere };
      else if (ctx.periodSevere && !(parsed && (parsed.periodHint || parsed.feel === 'period'))) ctxSummary.healthNote = '用户当前可能不适合高强度运动，请保守安排';
    }
    const skeleton = localPlan ? {
      conclusion: localPlan.conclusion, reasons: localPlan.reasons, tasks: localPlan.tasks,
      keyPrompts: localPlan.keyPrompts, safetyTips: localPlan.safetyTips,
      alternatives: localPlan.alternatives, metrics: localPlan.metrics, details: localPlan.details,
      recordFields: localPlan.recordFields,
    } : null;
    const prompt = `你是「个人智慧平台」的 DemandPlanEngine 方案生成器。请根据模块、用户需求、解析参数、上下文和本地规则骨架，生成更贴合、具体可执行的方案，并只返回严格 JSON（不要 markdown、不要解释）。
模块：${module}
用户原话：${String(demandText || '').trim() || '（无，按默认）'}
解析参数：${JSON.stringify(parsed || {})}
上下文摘要：${JSON.stringify(ctxSummary || {})}
本地规则骨架（可优化措辞与细节，但不得违反硬规则）：${JSON.stringify(skeleton || {})}
${_rulePromptFor((module === 'custom' && parsed && parsed.domain === 'teacher' && (parsed.lessonInputs || /幼儿园|学前|小学|初中|高中|大学|年级/.test(String(parsed.grade || '')))) ? 'lesson' : module, parsed || {})}
JSON 结构（必须使用这些字段名）：
{"parsed":{...},"conclusion":"引用具体参数的结论","reasons":["2~4条理由，结合用户输入与上下文"],"tasks":[{"title":"步骤/动作名","desc":"具体做法/示例/话术/组次","amountOrDuration":"时长或数量","tips":"要点","alternatives":["替代动作或版本"]}],"keyPrompts":["关键提问/执行话术"],"examples":["具体例子"],"safetyTips":["具体禁忌与边界"],"alternatives":[{"title":"同受众不同版本","desc":"","tips":[{"title":"","durationOrAmount":"","keyPoint":""}]}],"details":[{"heading":"","items":[""]}],"metrics":{"items":[{"label":"","value":""}]},"visualization":{"type":"tasks","title":"今日完成与近7天趋势","note":""},"recordFields":{"placeholder":"具体记录示例"}}
只输出 JSON 本体。`;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
        body: JSON.stringify({ model: cfg.model || 'deepseek-chat', messages: [{ role: 'user', content: prompt }], temperature: 0.45, stream: false }),
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) return { ok: false, error: 'http' };
      const json = await res.json();
      const content = (json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || '';
      const m = content.match(/\{[\s\S]*\}/);
      if (!m) return { ok: false, error: 'invalid' };
      const obj = JSON.parse(m[0]);
      const normalized = normalizeEnginePlan(obj, module, parsed || {}, ctx || {}, localPlan || {});
      const ruleModule = (module === 'custom' && parsed && parsed.domain === 'teacher' && (parsed.lessonInputs || /幼儿园|学前|小学|初中|高中|大学|年级/.test(String(parsed.grade || '')))) ? 'lesson' : module;
      const check = RuleValidator(ruleModule, normalized, parsed || {}, ctx || {});
      if (!check.ok) return { ok: false, error: 'rule', issues: check.issues };
      normalized.source = 'api';
      normalized.aiModel = cfg.model || 'deepseek-chat';
      normalized.parsed = Object.assign({}, normalized.parsed, { raw: (parsed && parsed.raw) || demandText || '' });
      if (localPlan && localPlan.lookup && !normalized.lookup) normalized.lookup = localPlan.lookup;
      return { ok: true, plan: normalized };
    } catch (err) {
      const isTimeout = err && (err.name === 'AbortError' || /abort/i.test(String(err.message || '')));
      return { ok: false, error: isTimeout ? 'timeout' : 'network' };
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------- 7. FeedbackAdapter：一句话微调 ---------- */
  function FeedbackAdapter(module, currentParsed, feedbackText, state, ctx) {
    const flags = parseFeedbackFlags(feedbackText);
    const parsed = _safeJSONClone(currentParsed || {});
    const cx = ctx || ContextResolver(state || {});
    const history = Array.isArray(state && state.feedbackHistory) ? state.feedbackHistory : [];
    parsed.feedback = Object.assign({}, parsed.feedback || {}, flags);

    if (module === 'fitness') {
      if (flags.gentle || flags.easier || flags.jointCare) parsed.gentle = true;
      if (flags.gentle) parsed.feel = 'tired';
      if (flags.easier) parsed.level = 'beginner';
      if (flags.harder) { parsed.level = 'trained'; if (!cx.periodSevere && !cx.sleepLow && !flags.gentle && !flags.jointCare) parsed.gentle = false; parsed.harder = true; }
      if (flags.minutes) parsed.minutes = String(flags.minutes);
      else if (flags.shorter && !parsed.minutes) parsed.minutes = '10';
      else if (flags.shorter) parsed.minutes = String(Math.max(8, Math.min(parseInt(parsed.minutes, 10) || 15, 10)));
      if (flags.noEquipment) { parsed.equipment = 'none'; if (parsed.quiet === undefined) parsed.quiet = true; }
      if (flags.indoor) parsed.quiet = true;
      if (flags.alr || flags.lactose) { /* not relevant */ }
      if (flags.jointCare) { parsed.jointCare = true; parsed.gentle = true; }
      if (flags.variant) parsed.variant = (Number(parsed.variant) || 0) + 1;
    } else if (module === 'meals') {
      if (flags.lactose) {
        parsed.lactose = true; parsed.allergies = Array.isArray(parsed.allergies) ? parsed.allergies.slice() : [];
        if (!parsed.allergies.some(a => /乳糖|乳制品/.test(a))) parsed.allergies.push('乳糖');
      }
      if (flags.minutes) parsed.minutes = String(flags.minutes);
      else if (flags.shorter) parsed.minutes = String(Math.max(8, Math.min(parseInt(parsed.minutes, 10) || 20, 15)));
      if (flags.easier || flags.gentle) parsed.easier = true;
      if (flags.variant) parsed.variant = (Number(parsed.variant) || 0) + 1;
    } else if (module === 'sleep') {
      if (flags.caffeine) parsed.caffeine = true;
      if (flags.overwork) parsed.overwork = true;
      if (flags.tired || flags.gentle) parsed.tired = true;
      if (flags.insomnia) parsed.insomnia = true;
      if (flags.shorter) parsed.quick = true;
      if (flags.variant) parsed.variant = (Number(parsed.variant) || 0) + 1;
    } else if (module === 'period') {
      if (flags.pain != null) { parsed.pain = flags.pain; }
      if (/痛|疼/.test(feedbackText) && flags.pain == null) parsed.pain = Math.max(Number(parsed.pain || 0), 6);
      if (flags.gentle) parsed.severe = true, parsed.pain = Math.max(Number(parsed.pain || 0), 6);
      if (flags.variant) parsed.variant = (Number(parsed.variant) || 0) + 1;
      parsed.severe = !!(parsed.severe || (parsed.day != null && parsed.day <= 2) || Number(parsed.pain || 0) >= 6);
    } else if (module === 'lesson') {
      if (flags.easier || flags.gentle) parsed.easier = true;
      if (flags.harder) parsed.harder = true;
      if (flags.minutes) { parsed.minutes = flags.minutes; if (parsed.lessonInputs) parsed.lessonInputs.minutes = String(flags.minutes); }
      else if (flags.shorter) { const m = Math.max(10, Math.round((parseInt(parsed.minutes, 10) || 40) * 0.8)); parsed.minutes = m; if (parsed.lessonInputs) parsed.lessonInputs.minutes = String(m); }
      if (flags.game && parsed.lessonInputs) parsed.lessonInputs.method = '游戏化实物';
      if (flags.variant) parsed.variant = (Number(parsed.variant) || 0) + 1;
    } else {
      if (flags.minutes) parsed.minutes = flags.minutes;
      else if (flags.shorter) parsed.minutes = 8;
      if (flags.noEquipment) parsed.noEquipment = true;
      if (flags.lactose) parsed.lactose = true;
      if (flags.gentle || flags.easier) parsed.gentle = true;
      if (flags.harder) parsed.harder = true;
      if (flags.indoor) parsed.indoor = true, parsed.quiet = true;
      if (flags.variant) parsed.variant = (Number(parsed.variant) || 0) + 1;
    }
    return { parsed, flags, summary: flags.summary, historyItem: { module, text: flags.raw, at: todayKey() } };
  }

  /* ---------- 8. DailyMix：新的一天本地轻量微调（不调用 API） ---------- */
  function DailyMixAdjust(entry, module, ctx, state) {
    if (!entry || !entry.plan) return entry;
    const today = todayKey();
    if (entry.day === today) return entry;
    const cx = ctx || ContextResolver(state || {});
    let refreshed = null;
    if (module === 'fitness' || module === 'meals' || module === 'sleep' || module === 'period' || module === 'lesson') {
      try {
        const parsed = Object.assign({}, entry.parsed || {});
        // 清理一次性微调标记，避免每天重复叠加
        delete parsed.feedback;
        if (module === 'fitness') { parsed.gentle = !!(parsed.gentle && (parsed.feel === 'tired' || parsed.jointCare)); }
        const local = PlanGenerator(module, parsed, cx, state || {}, entry.opts || {});
        if (local) refreshed = normalizeEnginePlan(local, module, parsed, cx);
      } catch (_) { refreshed = null; }
    }
    if (refreshed) {
      refreshed.reasons = (refreshed.reasons || []).slice(0, 4);
      refreshed.reasons.unshift(`今日微调（${today}）：已结合今日睡眠/经期/天气/昨日记录在本地刷新强度与提醒`);
      refreshed.reasons = refreshed.reasons.slice(0, 4);
      refreshed.source = 'local-daily';
      entry.plan = refreshed;
      entry.source = 'local-daily';
    } else {
      try {
        const cp = _safeJSONClone(entry.plan);
        cp.reasons = Array.isArray(cp.reasons) ? cp.reasons.slice(0, 4) : [];
        const note = cx.sleepLow ? '昨晚睡眠不足 6h → 今天先做最轻的一步'
          : cx.periodSevere ? '生理期不适 → 今天减量、优先休息'
          : (cx.rainy || cx.cold) ? '天气变化 → 优先室内/保暖安排'
          : '已根据今日状态刷新提醒并重排任务顺序';
        cp.reasons.unshift(`今日微调（${today}）：${note}`);
        cp.reasons = cp.reasons.slice(0, 4);
        if ((cx.periodSevere || cx.sleepLow) && Array.isArray(cp.tasks)) {
          const mins = (t) => { const mm = String(t.amountOrDuration || '').match(/(\d{1,3})/); return mm ? parseInt(mm[1], 10) : 99; };
          cp.tasks = cp.tasks.slice().sort((a, b) => mins(a) - mins(b));
        }
        entry.plan = cp;
        entry.source = entry.source === 'api' ? 'api-cached' : (entry.source || 'local-cached');
      } catch (_) { /* 保持原方案 */ }
    }
    entry.day = today;
    entry.dailyAdjustedAt = new Date().toISOString();
    PlanCache.set(entry.key, entry);
    return entry;
  }

  /* ---------- 9. 首页「今日三件要紧事」动态排序 ---------- */
  function buildTodayMustDo(state) {
    const s = state || {};
    const cx = ContextResolver(s);
    const today = todayKey();
    const now = new Date();
    const items = [];
    (s.tasks || []).filter(t => !t.done).forEach(t => {
      let score = 40 - (Number(t.priority) || 2) * 5;
      let when = '';
      if (t.dueAt) {
        const d = new Date(t.dueAt);
        const diffMin = (d - now) / 60000;
        when = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        if (diffMin < 0) score += 60; else if (diffMin <= 240) score += 35; else score += 15;
      }
      items.push({ title: t.title, subtitle: (when ? when + ' 截止 · ' : '') + ((Number(t.priority) || 2) === 1 ? '高优待办' : '待办事项'), module: 'tasks', reason: '待办', score });
    });
    (s.medicines || []).forEach(m => {
      if (m.takenDates && m.takenDates[today]) return;
      const [h, mm] = String(m.time || '08:00').split(':').map(Number);
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 8, mm || 0);
      const diff = (at - now) / 60000;
      items.push({ title: '服药：' + m.name, subtitle: (m.dose || '按医嘱') + ' · ' + (m.time || '08:00') + ' · 按时服药', module: 'medicine', reason: '按时服药', score: diff < 0 ? 56 : (diff <= 120 ? 42 : 20) });
    });
    if (cx.sleepLow) {
      const sp = buildSleepPlan(s.sleep || {}, s);
      items.push({ title: `午休 20 分钟 + 今晚 ${sp.bedTime} 提前上床`, subtitle: `昨晚仅睡 ${cx.sleepHours}h（<6h），今天别硬扛`, module: 'sleep', reason: '睡眠不足联动', score: 78 });
    }
    if (cx.periodSevere) {
      items.push({ title: '经期舒缓：热敷小腹 + 温热补铁 + 垫上拉伸', subtitle: `周期第 ${cx.cycleDay || 1} 天${cx.pain >= 6 ? ' · 痛经 ' + cx.pain + '/10' : ''} · RPE≤4、无跳跃`, module: 'period', reason: '生理期硬规则', score: 72 });
    } else if (cx.periodEarly) {
      items.push({ title: '经期前 2 天：温热饮食 + 轻柔拉伸', subtitle: `周期第 ${cx.cycleDay} 天 · 避免跳跃和大重量`, module: 'period', reason: '生理期护理', score: 58 });
    }
    if (cx.periodActive && cx.cycleDay != null && cx.cycleDay <= 5) {
      // 已由上面覆盖
    }
    if (!cx.workoutDone && !cx.periodSevere && !cx.sleepLow) {
      items.push({ title: cx.occupationId === 'office' ? '起身活动 10 分钟 / 今日训练' : '今日训练 15 分钟', subtitle: '今天还没运动：先完成最小一组，别等有空', module: 'fitness', reason: '今日活动', score: 32 });
    }
    if (cx.todayHighIntensity) {
      items.push({ title: '晚餐蛋白质略增 + 拉伸恢复', subtitle: '今天已完成高强度训练，给肌肉恢复留时间', module: 'meals', reason: '运动恢复联动', score: 46 });
    }
    const ml = (s.meals && s.meals.logs && s.meals.logs[today]) || {};
    if (cx.hour >= 6 && cx.hour < 10 && !ml.breakfast) items.push({ title: '吃早餐：蛋白质 + 主食 + 果蔬', subtitle: '还没打卡早餐' + (cx.lactose ? ' · 避开牛奶乳制品' : ''), module: 'meals', reason: '三餐打卡', score: 38 });
    if (cx.hour >= 11 && cx.hour < 14 && !ml.lunch) items.push({ title: '午餐：按现有食材选一道快手菜', subtitle: '还没打卡午餐' + (cx.lactose ? ' · 乳糖不耐已排除乳制品' : ''), module: 'meals', reason: '三餐打卡', score: 42 });
    if (cx.hour >= 17 && cx.hour < 21 && !ml.dinner) items.push({ title: '晚餐：清淡高蛋白 + 蔬菜', subtitle: '还没打卡晚餐' + (cx.todayHighIntensity ? ' · 今天训练过，蛋白质略增' : ''), module: 'meals', reason: '三餐打卡', score: 38 });
    if ((cx.rainy || cx.cold) && s.enabledModules && s.enabledModules.wardrobe) {
      items.push({ title: cx.rainy ? '出门带伞 + 防风外套' : '降温加衣：外套 + 长裤', subtitle: `${cx.temperature}°C · ${(s.weather && s.weather.condition) || ''}`, module: 'wardrobe', reason: '天气联动', score: 44 });
    }
    if (s.occupationId === 'teacher' && s.enabledModules && s.enabledModules.work) {
      const wp = buildWorkPlan(s.work || {});
      if (wp.todaySlots && wp.todaySlots.length) items.push({ title: `今日 ${wp.todaySlots.length} 节课：提前 10 分钟检查课件教具`, subtitle: `第一节 ${wp.todaySlots[0].startStr} · ${wp.todaySlots[0].name} · 课间喝温水护嗓`, module: 'work', reason: '职业上下文', score: 50 });
    }
    if (s.occupationId === 'lawyer' && !items.some(x => x.module === 'tasks')) items.push({ title: '核对 1 个案件时间线与期限', subtitle: '打开案件梳理模块继续推进', module: 'custom:preset:case_timeline', reason: '职业上下文', score: 40 });
    // 去重排序
    items.sort((a, b) => b.score - a.score);
    const seen = new Set();
    const out = [];
    for (const it of items) {
      if (out.length >= 3) break;
      if (seen.has(it.title)) continue;
      seen.add(it.title);
      out.push({ title: it.title, subtitle: it.subtitle, module: it.module, reason: it.reason });
    }
    const pads = [
      { title: '喝一杯温水，写下今天最重要的一件事', subtitle: '给今天定一个清晰锚点', module: 'tasks', reason: '今日开启' },
      { title: '看看今日天气与穿搭建议', subtitle: '出门前 10 秒确认', module: 'weather', reason: '日常提醒' },
      { title: '睡前 30 分钟放下手机', subtitle: '为今晚睡眠做准备', module: 'sleep', reason: '日常提醒' },
    ];
    let pi = 0;
    while (out.length < 3 && pi < pads.length) {
      if (!seen.has(pads[pi].title)) { out.push(pads[pi]); seen.add(pads[pi].title); }
      pi++;
    }
    return out;
  }


  global.WisdomData = {
    MODULE_REGISTRY,
    MEAL_PLANS,
    FITNESS_VARIANTS,
    FITNESS_LIBRARY,
    FITNESS_GROUPS,
    SLEEP_RITUALS,
    LEISURE_PICKS,
    todayKey,
    addDaysKey,
    haversineMeters,
    timeToMinutes,
    minutesToTime,
    loadState,
    saveState,
    createDemoState,
    createEmptyState,
    buildWeatherAdvice,
    buildMealRecommendation,
    MEAL_GOALS,
    ALLERGEN_OPTIONS,
    MEAL_FEELS,
    buildFitnessRecommendation,
    GENDER_OPTIONS,
    FITNESS_GOALS,
    FITNESS_LEVELS,
    FITNESS_FEELS,
    FITNESS_EQUIPMENTS,
    FITNESS_FOCUSES,
    buildLeisureRecommendation,
    LEISURE_MOODS,
    buildSportRecommendation,
    SPORT_LIBRARY,
    SPORT_TYPES,
    SPORT_VENUES,
    SPORT_FEELS,
    CUSTOM_MODULE_TEMPLATES,
    findCustomModuleTemplate,
    buildCustomModulePlan,
    finalizeCustomPlan,
    parseSceneGoalValues,
    matchLibraryNote,
    OCCUPATION_PRESETS,
    getOccupationPreset,
    buildOccupationGreeting,
    buildOccupationPresetModules,
    OCCUPATION_MODULE_SPECS,
    generateOccupationModulePlan,
    goalToOccupationInputs,
    DemandPlanEngine: {
      ContextResolver,
      IntentParser,
      RuleValidator,
      PlanGenerator,
      FeedbackAdapter,
      DailyMixAdjust,
      parseFeedbackFlags,
      PlanCache,
      normalizeEnginePlan,
      generateLocal,
      generateWithAI,
      buildTodayMustDo,
      buildEngineLessonPlan,
      buildEngineFitnessPlan,
      buildEngineMealsPlan,
      buildEngineSleepPlan,
      buildEnginePeriodPlan,
    },
    buildTaskBrief,
    buildSleepPlan,
    analyzeScreenSleep,
    syncScreenSleep,
    SCREEN_SLEEP_RULES,
    buildPeriodPlan,
    buildWardrobePlan,
    STYLE_OPTIONS,
    buildWorkPlan,
    buildTodayTimeline,
    computeDailyPulse,
    buildDailyAiBrief,
    buildContextDigest,
    answerLocalBrain,
    detectMemoTime,
    encryptBackup,
    decryptBackup,
    pickPetThought,
    solarPhase,
    resolveTheme,
    THEME_OPTIONS,
    computeSmartLinks,
    fetchRealWeather,
    ipLocation,
    reverseGeocodeCity,
    parseWeeks,
    courseOccursInWeek,
    colorForCourse,
    parseCourseText,
    checkSchedule,
    checkPeriods,
    generateSchedule,
    coursesBeyond,
    cycleDayOn,
    phaseOf,
    daysToNextPeriod,
  };
})(window);
