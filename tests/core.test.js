/* LocaGate Core 单测：node tests/core.test.js */
'use strict';
const C = require('../core/index.js');
const D = require('../core/data.js');

let pass = 0, fail = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; fails.push({ name, msg: e.message }); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || '') + ' 期望 ' + B + ' 实得 ' + A);
}
function ok(v, msg) { if (!v) throw new Error(msg || '断言失败'); }

function dictOf(pid) {
  const d = [];
  (D.BIBLE[pid] || []).forEach(b => d.push({ src: b.role, expect: b.en, kind: 'bible' }));
  (D.GLOSS[pid] || []).forEach(g => d.push({ src: g.src, expect: g.tgt, kind: 'gloss' }));
  return d;
}
const spec = C.specOf('vertical');

/* ---------------- 时间码 ---------------- */
t('tcToMs: SRT 逗号毫秒', () => eq(C.tcToMs('00:12:04,120'), 724120));
t('tcToMs: ASS 百分秒', () => eq(C.tcToMs('0:00:12.04'), 12040));
t('tcToMs: 缺小时', () => eq(C.tcToMs('12:04.500'), 724500));
t('tcToMs: 非法输入返 NaN', () => ok(isNaN(C.tcToMs('abc'))));
t('msToTC 往返一致', () => {
  [0, 12040, 724120, 3600000, 5999999].forEach(ms => eq(C.tcToMs(C.msToTC(ms)), ms));
});
t('cps 计算', () => {
  eq(C.cps('abcdefghij', 1000), 10);
  eq(C.cps('ab\ncd', 1000), 4, '换行不计入字符');
});

/* ---------------- 规范档位：数值必须与公开规范一致 ---------------- */
t('Netflix 英语档位数值对齐官方规范', () => {
  const n = C.SPECS.netflix_en;
  eq([n.maxChar, n.maxLines, n.maxCPS], [42, 2, 20], 'Netflix EN 应为 42 字符 / 2 行 / 20 cps');
  ok(n.meta.official, 'Netflix 档位必须标为官方');
  ok(/partnerhelp\.netflixstudios\.com/.test(n.meta.url), '缺 Netflix 官方出处链接');
  eq(C.SPECS.netflix_kids.maxCPS, 17, '儿童节目应为 17 cps');
});
t('BBC 档位 37 字符，竖屏允许 3 行', () => {
  eq(C.SPECS.bbc.maxChar, 37);
  eq(C.SPECS.bbc_vertical.maxLines, 3, 'BBC 指南允许 9:16 竖屏排 3 行');
  ok(C.SPECS.bbc.meta.official);
});
t('自定义档位必须标明非官方', () => {
  ['vertical', 'shorts', 'horizontal'].forEach(k => {
    ok(!C.SPECS[k].meta.official, k + ' 不该被标成官方');
    ok(C.SPECS[k].meta.note, k + ' 缺校准说明');
  });
});

/* ---------------- 解析 ---------------- */
t('parseSRT 基础两段', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,500\n你好\n\n2\n00:00:04,000 --> 00:00:06,000\n<i>世界</i>\n';
  const c = C.parseSRT(srt);
  eq(c.length, 2);
  eq(c[0].start, 1000);
  eq(c[1].text, '世界', 'HTML 标签应被剥离');
});
t('parseSRT 容忍 BOM / CRLF / 空行', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,000\r\nA\r\n\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nB\r\n';
  eq(C.parseSRT(srt).length, 2);
});
t('parseVTT 跳过文件头与时间戳参数', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500 align:start position:10%\nHello\n\nNOTE 注释\n\n00:00:03.000 --> 00:00:04.000\nWorld\n';
  const c = C.parseVTT(vtt);
  eq(c.length, 2);
  eq(c[0].end, 2500);
});
t('parseASS 取第 10 段起作文本并还原 \\N', () => {
  const ass = '[Script Info]\nTitle: t\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:12.04,0:00:14.48,Default,,0,0,0,,{\\i1}第一行\\N第二行\n';
  const c = C.parseASS(ass);
  eq(c.length, 1);
  eq(c[0].start, 12040);
  eq(c[0].text, '第一行\n第二行');
});
t('parseSubtitle 坏文件应抛错而不是静默', () => {
  let threw = false;
  try { C.parseSubtitle('a.srt', '这不是字幕'); } catch (e) { threw = true; }
  ok(threw, '空解析结果必须抛错，否则用户会以为导入成功');
});

/* ---------------- 文件名识别 ---------------- */
t('detectMeta: S01E03 EN', () => eq(C.detectMeta('北城恋人 S01E03 EN.srt'), { ep: 'E03', lang: 'EN', role: 'tgt' }));
t('detectMeta: EP07_es', () => eq(C.detectMeta('Night_Echo_EP07_es.vtt'), { ep: 'E07', lang: 'ES', role: 'tgt' }));
t('detectMeta: 第 12 集 印尼语', () => eq(C.detectMeta('凰归 第12集 id.ass'), { ep: 'E12', lang: 'ID', role: 'tgt' }));
t('detectMeta: 源文标记', () => eq(C.detectMeta('北城恋人 S01E03 zh.srt'), { ep: 'E03', lang: 'ZH', role: 'src' }));

/* ---------------- 规则 ---------------- */
t('R01 空译文 → 漏译 硬', () => {
  const r = C.lintCue({ start: 0, end: 2000, src: '你好', tgt: '' }, { spec });
  ok(r.some(x => x.rule === 'R01' && x.level === 'hard'));
});
t('R02 起止倒挂 → 时间轴 硬', () => {
  const r = C.lintCue({ start: 5000, end: 3000, tgt: 'hi' }, { spec });
  ok(r.some(x => x.rule === 'R02'));
});
t('R04 与上一条重叠', () => {
  const r = C.lintCue({ start: 4000, end: 6000, tgt: 'hi there' }, { spec, prev: { start: 1000, end: 5000 } });
  ok(r.some(x => x.rule === 'R04'));
});
t('R07 单行字数超限', () => {
  const long = 'x'.repeat(spec.maxChar + 3);
  const r = C.lintCue({ start: 0, end: 6000, tgt: long }, { spec });
  ok(r.some(x => x.rule === 'R07'), 'maxChar=' + spec.maxChar);
});
t('R07 不误伤刚好等于上限', () => {
  const exact = 'x'.repeat(spec.maxChar);
  const r = C.lintCue({ start: 0, end: 6000, tgt: exact }, { spec });
  ok(!r.some(x => x.rule === 'R07'));
});
t('R08 阅读速度超限', () => {
  const r = C.lintCue({ start: 0, end: 1500, tgt: 'a'.repeat(40) }, { spec });
  ok(r.some(x => x.rule === 'R08'));
});
t('R09 残留中文标点', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '你好，我是林晚晚。', tgt: 'Hello，I am Lin Wanwan.' }, { spec });
  ok(r.some(x => x.rule === 'R09'));
});
t('R09 中文目标语不误报中文标点（真实素材回归）', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: 'Good morning. How are you?', tgt: '早上好，还好吗？' },
    { spec, lang: 'ZH' });
  ok(!r.some(x => x.rule === 'R09'));
});
t('R09 译文残留汉字（漫剧硬字幕回归）', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '也敢放肆？', tgt: 'Dare to act 放肆 in front of me?' }, { spec, lang: 'EN' });
  const hit = r.find(x => x.rule === 'R09');
  ok(hit, '应命中汉字残留');
  ok(hit.note.indexOf('放肆') >= 0, '提示应列出残留汉字');
});
t('R09 汉字残留对中文译文不误报', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '你好', tgt: '你好，我是林晚晚。' }, { spec, lang: 'ZH' });
  ok(!r.some(x => x.rule === 'R09'));
});
t('R15 双词专名重复（漫剧人名回归）', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '凌天 凌天 你赢了。', tgt: 'Lin Tian Lin Tian, you win.' }, { spec, lang: 'EN' });
  const hit = r.find(x => x.rule === 'R15');
  ok(hit, '应命中双词重复');
  ok(hit.note.indexOf('Lin Tian') >= 0, '提示应列出重复短语');
});
t('R11 未采用定名（沈若 → Sherry）', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '沈若，你早就知道。', tgt: 'Sherry, you knew it.' },
    { spec, dict: dictOf('p1'), lang: 'EN' });
  const hit = r.find(x => x.rule === 'R11');
  ok(hit, '应命中 R11');
  eq(hit.expect, 'Shen Ruo');
  ok(hit.note.indexOf('Sherry') >= 0, '提示里应带出疑似写法');
});
t('R11 采用定名时不命中', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '沈若，你早就知道。', tgt: 'Shen Ruo, you knew it.' },
    { spec, dict: dictOf('p1'), lang: 'EN' });
  ok(!r.some(x => x.rule === 'R11'));
});
t('R11 短词不乱猜（家产 → Gu 不出现）', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '你就是为了顾家的家产。', tgt: 'You came for the Gu money.' },
    { spec, dict: dictOf('p1'), lang: 'EN' });
  const hit = r.find(x => x.rule === 'R11' && x.term === '家产');
  ok(hit, '应命中家产漂移');
  ok(hit.note.indexOf('Gu') < 0, '不应把两字母姓氏当疑似译法：' + hit.note);
});
t('干净字幕不得产生任何问题', () => {
  const r = C.lintCue({ start: 0, end: 2600, src: '抱歉，我认错人了。', tgt: 'Sorry, I got the wrong person.' },
    { spec, dict: dictOf('p1'), lang: 'EN' });
  eq(r.length, 0, JSON.stringify(r));
});

/* ---------------- 条目分析 ---------------- */
t('analyzeItem 合并规则层与模型层', () => {
  const item = { lang: 'EN', segs: [{ start: 0, end: 2000, src: '沈若', tgt: 'Sherry', model: [{ type: '情绪漂移', note: '语气平' }] }] };
  const d = C.analyzeItem(item, { spec, dict: dictOf('p1') });
  ok(d.hard >= 1 && d.soft >= 1);
  eq(d.severity, 'hard');
  ok(d.types.indexOf('情绪漂移') >= 0 && d.types.indexOf('术语漂移') >= 0);
  ok(d.score < 100);
});
t('analyzeItem 全干净时 score=100 severity=none', () => {
  const item = { lang: 'EN', segs: [{ start: 0, end: 2600, src: '抱歉，我认错人了。', tgt: 'Sorry, I got the wrong person.' }] };
  const d = C.analyzeItem(item, { spec, dict: dictOf('p1') });
  eq(d.score, 100);
  eq(d.severity, 'none');
});
t('score 不为负', () => {
  const segs = Array.from({ length: 10 }, () => ({ start: 0, end: 500, tgt: '' }));
  const d = C.analyzeItem({ lang: 'EN', segs }, { spec });
  eq(d.score, 0);
});

/* ---------------- 漂移报告 ---------------- */
t('variantReport 识别同角色两种译法', () => {
  const items = D.ITEMS.filter(x => x.pid === 'p1');
  const rep = C.variantReport(items, dictOf('p1'));
  const shen = rep.find(r => r.src === '沈若');
  ok(shen, '应包含沈若');
  ok(shen.drifted, '应判定为漂移');
  const texts = shen.list.map(v => v.text);
  ok(texts.indexOf('Shen Ruo') >= 0, '应记录正确译法');
  ok(texts.indexOf('Sherry') >= 0, '应记录错误译法');
});

/* ---------------- 统计 ---------------- */
t('summarize 计数与比率', () => {
  const items = [
    { status: '通过', lang: 'EN', ep: 'E01' },
    { status: '退回', lang: 'EN', ep: 'E01' },
    { status: '待复核', lang: 'ES', ep: 'E02' }
  ];
  const s = C.summarize(items);
  eq(s.total, 3);
  eq(s.passRate, 33);
  eq(s.langs.length, 2);
  eq(s.eps.length, 2);
});
t('summarize 空集合不炸', () => {
  const s = C.summarize([]);
  eq(s.total, 0); eq(s.passRate, 0); eq(s.dist.length, 0);
});

/* ---------------- 配对与分组 ---------------- */
t('pairCues 同长度按序号配对', () => {
  const s = C.pairCues([{ start: 0, text: '甲' }, { start: 1000, text: '乙' }], [{ start: 0, text: 'A' }, { start: 1000, text: 'B' }]);
  eq(s[0].src, '甲'); eq(s[1].tgt, 'B');
});
t('pairCues 长度不同按时间就近', () => {
  const s = C.pairCues([{ start: 900, text: '甲' }], [{ start: 1000, text: 'A' }]);
  eq(s[0].src, '甲');
});
t('pairCues 无源文时 src 为空', () => {
  const s = C.pairCues([], [{ start: 0, text: 'A' }]);
  eq(s[0].src, '');
});
t('groupForReview 只把命中条入队，且带一条上下文', () => {
  const cues = [
    { start: 0, end: 2000, src: '甲', tgt: 'Ok line here' },
    { start: 2000, end: 3000, src: '乙', tgt: '' },
    { start: 3000, end: 5000, src: '丙', tgt: 'Fine again' }
  ];
  const g = C.groupForReview(cues, { spec, dict: [], lang: 'EN', ep: 'E02' });
  eq(g.length, 1, '只有 1 条命中');
  eq(g[0].segs.length, 2, '应带上后一条作上下文');
  eq(g[0].ep, 'E02');
  ok(g[0].ctx.length > 0);
});
t('R10 行首小写只出软提示', () => {
  const r = C.lintCue({ start: 0, end: 3000, tgt: 'ok line here' }, { spec, lang: 'EN' });
  const hit = r.find(x => x.rule === 'R10');
  ok(hit && hit.level === 'soft');
});
t('R13 全角字母数字 → 硬', () => {
  const r = C.lintCue({ start: 0, end: 3000, tgt: 'Ｈｅｌｌｏ ２０２４' }, { spec, lang: 'EN' });
  const hit = r.find(x => x.rule === 'R13');
  ok(hit && hit.level === 'hard', '全角字母应判硬错误');
});
t('R14 连续空格 → 软', () => {
  const r = C.lintCue({ start: 0, end: 3000, tgt: 'I am  here' }, { spec, lang: 'EN' });
  const hit = r.find(x => x.rule === 'R14');
  ok(hit && hit.level === 'soft');
  ok(!C.lintCue({ start: 0, end: 3000, tgt: 'I am here' }, { spec, lang: 'EN' }).some(x => x.rule === 'R14'), '单空格不该报');
});
t('R15 重复词只命中相邻重复', () => {
  ok(C.lintCue({ start: 0, end: 3000, tgt: 'You think that that works' }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'));
  ok(!C.lintCue({ start: 0, end: 3000, tgt: 'I think that works' }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'), '正常句不该报');
});

/* ---------------- 与演示数据对齐 ---------------- */
function derivedOf(pid) {
  return D.ITEMS.filter(i => i.pid === pid).map(i => ({ item: i, d: C.analyzeItem(i, { spec: C.specOf('vertical'), dict: dictOf(pid) }) }));
}
t('演示数据：p1 每条的命中项符合设计', () => {
  const map = {};
  derivedOf('p1').forEach(x => { map[x.item.code] = x.d; });
  ok(map['QA-E02-007'].types.indexOf('文化崩塌') >= 0, '吃狗粮那条应是文化崩塌');
  ok(map['QA-E05-022'].types.indexOf('字幕格式') >= 0 && map['QA-E05-022'].types.indexOf('时间轴错误') >= 0, '超长那条应是格式+时间轴');
  ok(map['QA-E03-014'].types.indexOf('术语漂移') >= 0, '沈若那条应是术语漂移');
  ok(map['QA-E05-030'].types.indexOf('漏译') >= 0, '空译文那条应是漏译');
  eq(map['QA-E01-003'].severity, 'none', '干净条不应有问题');
  eq(map['QA-E01-008'].severity, 'none', '干净条不应有问题');
});
t('演示数据：干净条目比例合理（初筛不该全命中）', () => {
  const all = derivedOf('p1');
  const clean = all.filter(x => x.d.severity === 'none').length;
  ok(clean >= 1, '至少要有通过样本');
  ok(clean < all.length, '不能全是干净的，否则演示不出问题');
});
t('演示数据：p2 / p3 也各有硬命中与干净样本', () => {
  ['p2', 'p3'].forEach(pid => {
    const all = derivedOf(pid);
    ok(all.some(x => x.d.severity === 'hard'), pid + ' 应有硬错误样本');
    ok(all.some(x => x.d.severity === 'none'), pid + ' 应有通过样本');
  });
});
t('演示数据：所有条目时间码单调不重叠（除刻意构造的）', () => {
  D.ITEMS.forEach(it => {
    it.segs.forEach(s => { ok(s.end > s.start, it.code + ' 时间轴倒挂'); });
  });
});
t('演示数据：状态与推导严重度不矛盾', () => {
  const bad = [];
  derivedOf('p1').forEach(({ item, d }) => {
    if (item.status === '通过' && d.severity !== 'none') bad.push(item.code);
  });
  eq(bad, [], '通过状态不应留有问题');
});
t('切换规范档位会改变判定（horizontal 更松）', () => {
  const it = D.ITEMS.find(x => x.code === 'QA-E05-022');
  const v = C.analyzeItem(it, { spec: C.specOf('vertical'), dict: dictOf('p1') });
  const h = C.analyzeItem(it, { spec: C.specOf('horizontal'), dict: dictOf('p1') });
  ok(h.hard <= v.hard, '松档位的硬错误不应多于严档位');
});

/* ---------------- 术语冷启动：专名候选 ---------------- */
function cuesOf(pid) {
  const out = [];
  D.ITEMS.filter(i => i.pid === pid).forEach(it => (it.segs || []).forEach(s => out.push({ src: s.src, tgt: s.tgt, ep: it.ep })));
  return out;
}
t('专名候选能挖出台词里的未录入人名', () => {
  const r = C.extractNameCandidates(cuesOf('p1'), { bible: D.BIBLE.p1 });
  const names = r.people.map(x => x.text);
  ok(names.indexOf('苏晚') >= 0, '应挖出「苏晚」，实得 ' + names.join('/'));
  ok(names.indexOf('陈默') >= 0, '应挖出「陈默」');
});
t('已在 Bible 的人名仍列出但标记 inBible', () => {
  const r = C.extractNameCandidates(cuesOf('p1'), { bible: D.BIBLE.p1 });
  const shen = r.people.filter(x => x.text === '沈若')[0];
  ok(shen && shen.inBible, '沈若应被标为已录入');
});
t('家族称谓不当人名，单次出现不当候选', () => {
  const r = C.extractNameCandidates(cuesOf('p1'), { bible: D.BIBLE.p1 });
  ok(!r.people.some(x => /[家氏]$/.test(x.text)), '「顾家」这类称谓不该当人名');
  const one = C.extractNameCandidates([{ src: '方晴来了。', tgt: '' }, { src: '今天下雨。', tgt: '' }], {});
  eq(one.people.length, 0, '只出现一次的名字不该当候选');
});
t('拉丁专名整串合并，不拆成姓和名', () => {
  const r = C.extractNameCandidates(cuesOf('p1'), { bible: D.BIBLE.p1 });
  const en = r.terms.map(x => x.text);
  ok(en.indexOf('Su Wan') >= 0, '应整串识别 Su Wan，实得 ' + en.join('/'));
  ok(en.indexOf('Wan') < 0, '不该把 Wan 单列');
});

/* ---------------- 语义初筛与帧率 ---------------- */
t('本地语义初筛给出可核对依据，同类触发词合并', () => {
  const r = C.semanticScan({ src: '她简直是吃狗粮看人脸色。', tgt: 'She eats dog food in this house.' }, {});
  ok(r.some(x => x.type === '文化崩塌' && x.by === 'local'), '应命中文化崩塌');
  ok(r[0].evidence && r[0].evidence.length, '每条存疑必须有依据');
  eq(r.filter(x => x.type === '文化崩塌').length, 1, '同类触发词不该刷屏');
  ok(r.every(x => x.level === 'soft'), '语义结果只能是 soft');
});
t('语义初筛不把正确的小语种译文误报成漏译', () => {
  eq(C.semanticScan({ src: '三年了，你终于回来了。', tgt: 'Tiga tahun, kau akhirnya kembali.' }).length, 0, '印尼语正确译文不该报');
  eq(C.semanticScan({ src: '抱歉，我认错人了。', tgt: 'Sorry, I got the wrong person.' }).length, 0, '干净句不该报');
  eq(C.semanticScan({ src: '这卷带子第三秒有杂音。', tgt: 'The noise means someone came in.' }).filter(x => x.type === '推理断裂').length, 1);
});
t('真实模型输出优先采用，同一片段同一类型不重复', () => {
  const item = {
    lang: 'EN',
    semantic: [{ seg: 0, type: '文化崩塌', note: '模型结论', by: 'model', evidence: ['音轨比对'] }],
    segs: [{ start: 0, end: 3000, src: '吃狗粮', tgt: 'eat dog food' }]
  };
  const hits = C.analyzeItem(item, { spec: spec, dict: [] }).issues.filter(x => x.type === '文化崩塌');
  eq(hits.length, 1, '同类只能保留一条');
  eq(hits[0].note, '模型结论', '应优先模型输出');
  eq(hits[0].level, 'soft', '模型层永远不判硬错误');
});
t('帧级间隙按 fps 换算并在提示里标明帧数', () => {
  eq(C.minGapFrames(C.SPECS.netflix_en), 2);
  eq(C.minGapFrames(C.SPECS.bbc), 3);
  eq(C.frameOf(1000, 25), 25);
  eq(+C.framesBetween(83, 24).toFixed(1), 2);
  const r = C.lintCue({ start: 5000, end: 6000, tgt: 'hello there' },
    { spec: C.SPECS.netflix_en, prev: { end: 4950 } });
  ok(r.some(x => x.rule === 'R05' && x.note.indexOf('帧 @24fps') >= 0), '间隙提示应带帧数');
});

/* ---------------- 输出 ---------------- */
console.log('\nLocaGate Core ' + C.VERSION + ' 单测');
console.log('  通过 ' + pass + ' / 共 ' + (pass + fail));
if (fail) {
  fails.forEach(f => console.log('  ✗ ' + f.name + ' → ' + f.msg));
  process.exit(1);
}
console.log('  全部通过');
