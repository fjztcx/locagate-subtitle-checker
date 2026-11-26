/*!
 * LocaGate 演示数据（可整份替换为后端返回）
 * 说明：这里只存「事实」——字幕原文、译文、模型层提示、人工判定。
 * 规则类问题一律由 core.js 在运行时依据规范档位实时推导，不预先写死。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.LocaData = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PROJECTS = [
    { id: 'p1', title: '北城恋人', genre: '都市言情', desc: '先婚后爱 · 豪门恩怨', episodes: 5, langs: ['EN', 'ES'], client: '晨星译制工作室', updated: '今天 11:31' },
    { id: 'p2', title: '暗夜回响', genre: '都市悬疑', desc: '复仇悬疑 · 双向对峙', episodes: 6, langs: ['EN'], client: '南岸内容组', updated: '昨天 22:10' },
    { id: 'p3', title: '凰归', genre: '古装复仇', desc: '嫡女归位 · 宫闱权谋', episodes: 4, langs: ['EN', 'ID'], client: '晨星译制工作室', updated: '周二 18:42' }
  ];

  var BATCHES = [
    { id: 'b1c', pid: 'p1', name: '返修 · 第 3 轮', round: 3, status: 'active', spec: 'vertical', importedAt: '今天 09:12', cueTotal: 96, partialSrc: false },
    { id: 'b1b', pid: 'p1', name: '首交 · 第 2 轮', round: 2, status: 'archived', spec: 'vertical', importedAt: '11-21 14:20', archivedAt: '11-22 10:05', cueTotal: 148, flaggedSegs: 49, passRate: 67 },
    { id: 'b1a', pid: 'p1', name: '试跑 · 第 1 轮', round: 1, status: 'archived', spec: 'horizontal', importedAt: '11-18 10:02', archivedAt: '11-18 18:40', cueTotal: 120, flaggedSegs: 47, passRate: 61 },
    { id: 'b2a', pid: 'p2', name: '首交 · 第 1 轮', round: 1, status: 'active', spec: 'vertical', importedAt: '昨天 22:10', cueTotal: 84, partialSrc: false },
    { id: 'b3b', pid: 'p3', name: '返修 · 第 2 轮', round: 2, status: 'active', spec: 'vertical', importedAt: '周二 18:42', cueTotal: 72, partialSrc: false },
    { id: 'b3a', pid: 'p3', name: '首交 · 第 1 轮', round: 1, status: 'archived', spec: 'vertical', importedAt: '11-16 09:30', archivedAt: '11-17 16:12', cueTotal: 96, flaggedSegs: 38, passRate: 60 }
  ];

  var BIBLE = {
    p1: [
      { role: '林晚晚', en: 'Lin Wanwan', type: '女主', first: 'E01' },
      { role: '顾承渊', en: 'Gu Chengyuan', type: '男主', first: 'E01' },
      { role: '沈若', en: 'Shen Ruo', type: '女二', first: 'E02', note: 'E03 ES 版被译作 Sherry，须全剧统一为 Shen Ruo' },
      { role: '顾老夫人', en: 'Old Madam Gu', type: '称谓', first: 'E01' },
      { role: '总裁', en: 'CEO', type: '称谓', first: 'E01', note: '不可译为 Mr. President' }
    ],
    p2: [
      { role: '陆沉', en: 'Lu Chen', type: '男主', first: 'E01' },
      { role: '罗队', en: 'Captain Luo', type: '刑警队长', first: 'E01', note: '全剧统一 Captain Luo，不可用 Officer' },
      { role: '阿鬼', en: 'Ah Gui', type: '线人', first: 'E02' }
    ],
    p3: [
      { role: '沈昭', en: 'Shen Zhao', type: '女主', first: 'E01' },
      { role: '皇后', en: 'Permaisuri', type: '称谓', first: 'E01' },
      { role: '太后', en: 'Ibu Suri', type: '称谓', first: 'E02' }
    ]
  };

  var GLOSS = {
    p1: [
      { src: '婚约', tgt: 'engagement', cat: '剧情术语' },
      { src: '继母', tgt: 'stepmother', cat: '人物关系' },
      { src: '离婚协议', tgt: 'divorce papers', cat: '剧情术语' },
      { src: '家产', tgt: 'family estate', cat: '剧情术语', note: '指家族财产，不可窄化为 money' },
      { src: '婚约作废', tgt: 'the engagement is off', cat: '固定搭配' }
    ],
    p2: [
      { src: '内鬼', tgt: 'mole', cat: '剧情术语' }
    ],
    p3: [
      { src: '嫡女', tgt: 'the true-born daughter', cat: '身份称谓' },
      { src: '庶女', tgt: "the concubine's daughter", cat: '身份称谓' },
      { src: '赐婚', tgt: 'royal decree of marriage', cat: '剧情术语' }
    ]
  };

  var ITEMS = [
    /* ---------- 北城恋人 ---------- */
    {
      id: 'i1', pid: 'p1', bid: 'b1c', code: 'QA-E03-011', ep: 'E03', lang: 'EN',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '林晚晚被继母逼着签离婚协议，顾承渊赶到解围，当场质问对方。',
      segs: [
        { start: 724120, end: 726480, src: '你做了这些事，还想一走了之？', tgt: "You can't just walk away after that." },
        { start: 727020, end: 729300, src: '我会让你天天后悔。', tgt: "I'll make you regret it every day." }
      ],
      history: [{ t: '09:12', who: '系统初筛', act: '模型层标记 1 处语气偏弱（存疑）' }]
    },
    {
      id: 'i2', pid: 'p1', bid: 'b1c', code: 'QA-E02-007', ep: 'E02', lang: 'EN',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '女主在婆家受气，旁白用中文俗语形容她看人脸色过活。',
      segs: [
        { start: 331600, end: 334120, src: '她在这个家里简直是吃狗粮看人脸色。', tgt: 'She eats dog food in this house.' },
        { start: 334400, end: 336080, src: '谁都可以给她脸色看。', tgt: 'Anyone can look down on her.' }
      ],
      history: [{ t: '09:14', who: '系统初筛', act: '模型层标记 1 处俗语直译风险（存疑）' }]
    },
    {
      id: 'i3', pid: 'p1', bid: 'b1c', code: 'QA-E04-019', ep: 'E04', lang: 'ES',
      status: '仲裁', reviewer: '王译审', note: '西语版漏掉「当年 / 顾家」两层限定，人物关系指向变弱，升级资深译审定夺。', manualFlags: ['漏译', '推理断裂'],
      ctx: '男主调查女主身世，管家拿出旧照片与书信，关键信息在台词里一带而过。',
      segs: [
        { start: 1082100, end: 1085500, src: '这张照片里的女孩，才是当年顾家真正要找的人。', tgt: 'La chica de la foto es quien buscaban.' },
        { start: 1086000, end: 1088200, src: '照片背后写着她的名字。', tgt: 'Detrás de la foto está su nombre.' }
      ],
      history: [
        { t: '10:58', who: '系统初筛', act: '模型层标记 2 处信息缺失（存疑）' },
        { t: '11:05', who: '王译审', act: '判定存疑，升级仲裁' }
      ]
    },
    {
      id: 'i4', pid: 'p1', bid: 'b1c', code: 'QA-E01-003', ep: 'E01', lang: 'EN',
      status: '通过', reviewer: '李校对', note: '', manualFlags: [],
      ctx: '男女主初次见面，餐厅误会。',
      segs: [
        { start: 131300, end: 133900, src: '抱歉，我认错人了。', tgt: 'Sorry, I got the wrong person.' },
        { start: 134200, end: 136600, src: '没关系，这里座位确实不好找。', tgt: 'No worries, seats are hard to find.' }
      ],
      history: [{ t: '09:40', who: '系统初筛', act: '规则校验全部通过' }, { t: '09:52', who: '李校对', act: '复核通过' }]
    },
    {
      id: 'i5', pid: 'p1', bid: 'b1c', code: 'QA-E05-022', ep: 'E05', lang: 'EN',
      status: '退回', reviewer: '李校对', note: '字数超限且时长偏紧，退回按档位规范断句、重排时间轴。', manualFlags: ['字幕格式', '时间轴错误'],
      ctx: '争吵后女主转身离开，长镜头跟拍。',
      segs: [
        { start: 1300000, end: 1301500, src: '你走！以后都不要再回来。', tgt: "Leave now and don't ever come back again." },
        { start: 1301800, end: 1304000, src: '（摔门声）', tgt: '(Door slams shut)' }
      ],
      history: [{ t: '10:12', who: '系统初筛', act: '规则命中单行字数与阅读速度超限' }, { t: '10:30', who: '李校对', act: '退回修订' }]
    },
    {
      id: 'i6', pid: 'p1', bid: 'b1c', code: 'QA-E03-014', ep: 'E03', lang: 'ES',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '女二沈若出场，与女主正面对峙。',
      segs: [
        { start: 558200, end: 560600, src: '沈若，你早就知道这一切，对不对？', tgt: 'Sherry, lo sabías desde el principio.' },
        { start: 561000, end: 563400, src: '我只是在保护我自己。', tgt: 'Solo me protegía a mí misma.' }
      ],
      history: [{ t: '09:31', who: '系统初筛', act: '术语库比对命中角色名漂移' }]
    },
    {
      id: 'i7', pid: 'p1', bid: 'b1c', code: 'QA-E02-015', ep: 'E02', lang: 'EN',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '宴会场景，男主低声交代助理安排车。',
      segs: [
        { start: 847400, end: 849100, src: '（低声）车安排好了吗？', tgt: '(low voice) Car ready?' },
        { start: 849400, end: 852200, src: '十分钟后在后门等。', tgt: 'Wait at the back door in ten minutes.' }
      ],
      history: [{ t: '09:35', who: '系统初筛', act: '模型层标记 1 处配音节奏存疑' }]
    },
    {
      id: 'i8', pid: 'p1', bid: 'b1c', code: 'QA-E04-025', ep: 'E04', lang: 'EN',
      status: '退回', reviewer: '王译审', note: '家族财产语境被窄化成钱，退回重译并核对术语「家产 = family estate」。', manualFlags: ['文化崩塌', '术语漂移'],
      ctx: '家族对峙，继母指责女主图家产。',
      segs: [
        { start: 1335800, end: 1338200, src: '你接近承渊，不就是为了顾家的家产？', tgt: 'You came for the Gu family money?' },
        { start: 1338600, end: 1340900, src: '我没有。', tgt: "I didn't." }
      ],
      history: [
        { t: '09:58', who: '系统初筛', act: '术语比对命中「家产」未采用定名' },
        { t: '10:18', who: '王译审', act: '退回修订' }
      ]
    },
    {
      id: 'i9', pid: 'p1', bid: 'b1c', code: 'QA-E05-030', ep: 'E05', lang: 'EN',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '男主放狠话护住女主，气氛最紧的一场。',
      segs: [
        { start: 1562000, end: 1564400, src: '你要是敢动她一根头发，我让你生不如死。', tgt: '' },
        { start: 1565000, end: 1567000, src: '我说到做到。', tgt: 'I mean it.' }
      ],
      history: [{ t: '10:02', who: '系统初筛', act: '规则命中空译文' }]
    },
    {
      id: 'i10', pid: 'p1', bid: 'b1c', code: 'QA-E01-008', ep: 'E01', lang: 'ES',
      status: '通过', reviewer: '李校对', note: '', manualFlags: [],
      ctx: '顾老夫人把房契交给女主，认下这个孙媳。',
      segs: [
        { start: 200000, end: 203000, src: '这栋房子以后就是你的家。', tgt: 'Esta casa será tu hogar desde ahora.' },
        { start: 203400, end: 205600, src: '谢谢您，夫人。', tgt: 'Gracias, señora.' }
      ],
      history: [{ t: '09:44', who: '系统初筛', act: '规则校验全部通过' }, { t: '09:55', who: '李校对', act: '复核通过' }]
    },
    {
      id: 'i11', pid: 'p1', bid: 'b1c', code: 'QA-E03-016', ep: 'E03', lang: 'ES',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '沈若与女主在走廊擦肩，台词冷淡。',
      segs: [
        { start: 602000, end: 604400, src: '沈若，我们之间没什么好谈的。', tgt: "Shen Ruo, there's nothing to discuss." },
        { start: 604800, end: 607000, src: '你走吧。', tgt: 'Just go.' }
      ],
      history: [{ t: '10:20', who: '系统初筛', act: '定名一致；模型层标记 1 处语气存疑' }]
    },

    {
      id: 'i12', pid: 'p1', bid: 'b1c', code: 'QA-E04-028', ep: 'E04', lang: 'ES',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '沈若被质问后情绪失控，走廊对峙升级。',
      segs: [
        { start: 980000, end: 982400, src: '沈若，你别逼我。', tgt: "Sherry, don't push me." },
        { start: 982800, end: 985000, src: '我什么都不会说。', tgt: "I won't say a word." }
      ],
      history: [{ t: '10:26', who: '系统初筛', act: '术语库比对命中角色名漂移' }]
    },

    /* ---------- 暗夜回响 ---------- */
    {
      id: 'j1', pid: 'p2', bid: 'b2a', code: 'QA-E02-004', ep: 'E02', lang: 'EN',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '刑警在旧仓库发现一盘录音带，罗队怀疑内部有人泄密。',
      segs: [
        { start: 432000, end: 435200, src: '那卷录音带里第三秒的杂音，是有人开门。', tgt: 'The noise means someone came in.' },
        { start: 435600, end: 437800, src: '也就是说，那天夜里不止我们两个人在场。', tgt: "We weren't alone that night." }
      ],
      history: [{ t: '21:40', who: '系统初筛', act: '模型层标记 1 处推理链断裂（存疑）' }]
    },
    {
      id: 'j2', pid: 'p2', bid: 'b2a', code: 'QA-E03-009', ep: 'E03', lang: 'EN',
      status: '退回', reviewer: '王译审', note: '称呼与 Bible 不一致，退回统一为 Captain Luo。', manualFlags: ['术语漂移'],
      ctx: '警局走廊，罗队与下属低声交谈。',
      segs: [
        { start: 680000, end: 682600, src: '罗队，监控被人提前关了。', tgt: 'Officer Luo, cameras cut early.' },
        { start: 683000, end: 685000, src: '谁有这个权限？', tgt: 'Who has that kind of access?' }
      ],
      history: [{ t: '21:52', who: '系统初筛', act: '术语比对命中角色称谓漂移' }, { t: '22:04', who: '王译审', act: '退回修订' }]
    },
    {
      id: 'j3', pid: 'p2', bid: 'b2a', code: 'QA-E01-002', ep: 'E01', lang: 'EN',
      status: '通过', reviewer: '李校对', note: '', manualFlags: [],
      ctx: '雨夜，两人在巷口碰头。',
      segs: [
        { start: 100000, end: 102600, src: '你迟到了十分钟。', tgt: "You're ten minutes late." },
        { start: 103000, end: 105400, src: '路上出了点事。', tgt: 'Something came up on the way.' }
      ],
      history: [{ t: '21:20', who: '系统初筛', act: '规则校验全部通过' }, { t: '21:30', who: '李校对', act: '复核通过' }]
    },
    {
      id: 'j4', pid: 'p2', bid: 'b2a', code: 'QA-E04-015', ep: 'E04', lang: 'EN',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '男主在祠堂对父亲摊牌。',
      segs: [
        { start: 930000, end: 933000, src: '我早就不是你眼里那个听话的儿子了。', tgt: "I'm not your good son anymore." },
        { start: 933400, end: 935600, src: '你想让我跪到什么时候？', tgt: 'How long do you want me on my knees?' }
      ],
      history: [{ t: '21:58', who: '系统初筛', act: '模型层标记 1 处情绪落点存疑' }]
    },

    /* ---------- 凰归 ---------- */
    {
      id: 'k1', pid: 'p3', bid: 'b3b', code: 'QA-E02-006', ep: 'E02', lang: 'EN',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '祠堂前，庶妹当众羞辱归来的嫡女。',
      segs: [
        { start: 378000, end: 381000, src: '你一个庶女，也配与嫡女争这口气？', tgt: "A concubine's child dares to fight?" },
        { start: 381400, end: 383600, src: '姐姐说笑了。', tgt: 'You flatter me, sister.' }
      ],
      history: [{ t: '18:44', who: '系统初筛', act: '模型层标记 1 处身份语境丢失（存疑）' }]
    },
    {
      id: 'k2', pid: 'p3', bid: 'b3b', code: 'QA-E03-011', ep: 'E03', lang: 'ID',
      status: '待复核', reviewer: '—', note: '', manualFlags: [],
      ctx: '皇后銮驾入宫，众人跪迎。',
      segs: [
        { start: 584000, end: 587000, src: '皇后娘娘驾到。', tgt: 'Ratu datang.' },
        { start: 587400, end: 589600, src: '都跪下。', tgt: 'Tunduk semua.' }
      ],
      history: [{ t: '18:50', who: '系统初筛', act: '术语比对命中称谓未采用定名' }]
    },
    {
      id: 'k3', pid: 'p3', bid: 'b3b', code: 'QA-E01-001', ep: 'E01', lang: 'ID',
      status: '通过', reviewer: '李校对', note: '', manualFlags: [],
      ctx: '开场，女主回到故宅门前。',
      segs: [
        { start: 40000, end: 43000, src: '三年了，你终于回来了。', tgt: 'Tiga tahun, kau akhirnya kembali.' }
      ],
      history: [{ t: '18:30', who: '系统初筛', act: '规则校验全部通过' }, { t: '18:38', who: '李校对', act: '复核通过' }]
    },
    /* 这两条用于演示「字幕专名扫描」：台词里的高频人名尚未录入 Bible，
       初始状态能看到 2 个待确认候选，点一下即可填进录入表单。 */
    {
      id: 'i17', pid: 'p1', bid: 'b1c', code: 'QA-E04-021', ep: 'E04', lang: 'EN',
      status: '通过', reviewer: '李校对', note: '', manualFlags: [],
      ctx: '苏晚来探班，顺口提起林晚晚的近况。',
      segs: [
        { start: 300000, end: 302200, src: '苏晚，你怎么来了？', tgt: 'Su Wan, what brings you here?' },
        { start: 302600, end: 304800, src: '苏晚说她会晚点到。', tgt: 'Su Wan said she would be late.' },
        { start: 305200, end: 307000, src: '苏晚最近很忙。', tgt: 'Su Wan has been busy lately.' }
      ],
      history: [{ t: '11:02', who: '系统初筛', act: '规则校验全部通过' }, { t: '11:15', who: '李校对', act: '复核通过' }]
    },
    {
      id: 'i18', pid: 'p1', bid: 'b1c', code: 'QA-E05-009', ep: 'E05', lang: 'EN',
      status: '通过', reviewer: '李校对', note: '', manualFlags: [],
      ctx: '陈默送来一份旧合同，提醒女主看清条款。',
      segs: [
        { start: 410000, end: 412400, src: '陈默，这份合同你看过了吗？', tgt: 'Chen Mo, have you read this contract?' },
        { start: 412800, end: 415400, src: '陈默说条款有问题。', tgt: 'Chen Mo says the terms are wrong.' }
      ],
      history: [{ t: '11:20', who: '系统初筛', act: '规则校验全部通过' }, { t: '11:26', who: '李校对', act: '复核通过' }]
    }
  ];

  return { PROJECTS: PROJECTS, BATCHES: BATCHES, BIBLE: BIBLE, GLOSS: GLOSS, ITEMS: ITEMS };
});
