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
    { label: '第 1 / 3 套 · 经典降刺激', actions: ['远离屏幕蓝光', '温水泡脚 10 分钟', '4-7-8 腹式呼吸'] },
    { label: '第 2 / 3 套 · 脑力放空', actions: ['写下明日 3 件小事', '调暗卧室灯光', '听 10 分钟白噪音'] },
    { label: '第 3 / 3 套 · 身体松解', actions: ['热敷肩颈 8 分钟', '小腿拉伸', '卧床冥想扫描'] },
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
      theme: 'light', // auto | light | dark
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
      if (parsed.sleep && !parsed.sleep.screen) parsed.sleep.screen = { enabled: true, events: [], sessions: [], lastAnalyzedAt: null };
      if (parsed.sports && !Array.isArray(parsed.sports.runs)) parsed.sports.runs = [];
      if (parsed.sports && !parsed.sports.logs) parsed.sports.logs = {};
      if (parsed.sports && !parsed.sports.prefs) parsed.sports.prefs = { type: '全部', venue: '不限', minutes: 30, feel: 'normal', note: '' };
      if (parsed.sleep && !parsed.sleep.logs) parsed.sleep.logs = {};
      if (parsed.sleep && !parsed.sleep.bedTime) parsed.sleep.bedTime = '23:15';
      // 迁移：新版本新增的内置模块（如「运动」）补进旧存档的模块列表与开关
      if (parsed.moduleOrder && Array.isArray(parsed.moduleOrder)) {
        MODULE_REGISTRY.forEach(m => { if (!parsed.moduleOrder.includes(m.id)) parsed.moduleOrder.push(m.id); });
      }
      if (parsed.enabledModules && typeof parsed.enabledModules === 'object') {
        MODULE_REGISTRY.forEach(m => { if (typeof parsed.enabledModules[m.id] === 'undefined') parsed.enabledModules[m.id] = true; });
      }
      return Object.assign(createDemoState(), parsed);
    } catch (_) {
      return createDemoState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // 隐私模式下忽略配额异常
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

  function buildMealRecommendation(prefs) {
    const p = prefs || {};
    const reasons = [];
    const people = p.people || 1;
    const minutes = p.minutes || 30;
    const allergies = p.allergies || [];

    // 1. 先按食材匹配：有食材就推荐能做的菜，不自说自话
    const matches = matchDishes(p.ingredients);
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

    const plan = MEAL_PLANS[idx % MEAL_PLANS.length];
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

  function buildFitnessRecommendation(prefs, gender) {
    const p = prefs || {};
    const g = gender === 'male' ? 'male' : 'female';
    const reasons = [];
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

    if (feel === 'tired') { variant = 3; reasons.push('今天疲惫 → 换轻柔舒缓恢复'); }
    else if (feel === 'sore') { reasons.push('身体酸痛 → 避开同部位，偏恢复'); }

    if (minutes < 15) { variant = 0; reasons.push('时间短（' + minutes + ' 分钟）→ 全身激活优先'); }
    else if (minutes >= 30) { variant = 2; reasons.push('时间充裕 → 可选燃脂循环'); }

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
    if (focus !== 'full' && focus !== 'recovery') {
      const fl = (FITNESS_FOCUSES.find(f => f.key === focus) || {}).label || '';
      plan = { ...plan, name: `${minutes} 分钟${fl}训练`, minutes };
    }
    return { variant: variant % FITNESS_VARIANTS.length, plan, exercises, reasons, minutes };
  }

  /* ---------- 娱乐偏好与推荐 ---------- */
  const LEISURE_MOODS = [
    { key: 'relax', label: '想放松' },
    { key: 'charge', label: '想充电' },
    { key: 'bored', label: '无聊打发' },
    { key: 'anxious', label: '焦虑想静下来' },
  ];

  function buildLeisureRecommendation(prefs) {
    const p = prefs || {};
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

  function buildSportRecommendation(prefs, weather, gender) {
    const p = prefs || {};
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

    const scored = pool.map(s => {
      let score = 0;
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

  function buildSleepPlan(sleepState) {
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
      napNote = deficit >= 1.5 ? '昨晚欠睡较多，中午建议补眠 20 分钟' : '可午休 15 分钟恢复精力';
      if (!hasPlan) {
        advancedMinutes = deficit >= 1.5 ? 45 : 30;
        recMins -= advancedMinutes;
      }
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
      const sp = buildSleepPlan(state.sleep);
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
    const sp = buildSleepPlan(state.sleep);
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
    const sp = buildSleepPlan(state.sleep);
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
      const sp = buildSleepPlan(state.sleep);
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
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max&timezone=auto&forecast_days=5`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('气象接口响应失败');
    const data = await res.json();
    const curTemp = Math.round(data.current?.temperature_2m ?? 20);
    const cond = wmoToChinese(data.current?.weather_code ?? 1);
    const wind = Math.round(data.current?.wind_speed_10m ?? 10);
    const dayLabels = ['今天', '明天', '后天', '第4天', '第5天'];
    const forecast = (data.daily?.time || []).slice(0, 5).map((dt, i) => ({
      date: dt,
      day: dayLabels[i] || dt.slice(5),
      text: wmoToChinese(data.daily.weather_code?.[i] ?? 1),
      min: Math.round(data.daily.temperature_2m_min?.[i] ?? curTemp - 4),
      max: Math.round(data.daily.temperature_2m_max?.[i] ?? curTemp + 2),
      precip: Math.round(data.daily.precipitation_probability_max?.[i] ?? 0),
    }));
    const hourly = (data.hourly?.time || []).slice(0, 18).filter((_, idx) => idx % 3 === 0).map((t, i) => ({
      time: t.slice(11, 16),
      temp: Math.round(data.hourly.temperature_2m?.[i * 3] ?? curTemp),
      icon: 'sun',
    }));
    return {
      city: `定位 (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
      condition: cond,
      temperature: curTemp,
      tempMin: forecast[0]?.min ?? curTemp - 3,
      tempMax: forecast[0]?.max ?? curTemp + 3,
      precip: forecast[0]?.precip ?? 0,
      uvIndex: Math.round(data.daily?.uv_index_max?.[0] ?? 4),
      windDay: wind,
      aqi: 38,
      aqiCategory: '优',
      hourly,
      forecast,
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
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?latitude=${lat}&longitude=${lon}&count=1&language=zh&format=json`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return null;
      const j = await res.json();
      const r = j.results && j.results[0];
      if (!r) return null;
      return [r.name, r.admin1].filter(Boolean).join(' · ') || null;
    } catch (_) {
      return null;
    }
  }

  function pickPetThought(state) {
    const now = new Date();
    const hour = now.getHours();
    const today = todayKey(now);
    const sp = buildSleepPlan(state.sleep);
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
