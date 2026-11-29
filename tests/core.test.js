/* LocaGate Core 单测：node tests/core.test.js */
'use strict';
const C = require('../core/index.js');
const D = require('./fixtures/data.js');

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
t('R15 只判紧邻重复：虚词豁免，真重复仍拦', () => {
  /* 独立审查 2026-11-27 用真实英文素材证明 "that that" / "this, this way" 是合法表达，
     故虚词不再拦；但 "good good" 这类真复制粘贴残留必须拦住。 */
  ok(!C.lintCue({ start: 0, end: 3000, tgt: 'You think that that works' }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'),
    '虚词 that 的紧邻重复属合法表达，不该报');
  ok(!C.lintCue({ start: 0, end: 3000, tgt: 'I think that works' }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'), '正常句不该报');
  ok(C.lintCue({ start: 0, end: 3000, tgt: 'This is good good news' }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'), '真重复要拦');
  ok(C.lintCue({ start: 0, end: 3000, tgt: 'I I cannot do it' }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'), '单字母重复也要拦（旧正则词长≥2，漏判）');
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

/* ---------------- R03 / R06 / R12：此前没有直接断言，补上 ---------------- */
t('R03: 时长超过档位上限', () => {
  const r = C.lintCue({ start: 0, end: 8000, tgt: 'hello there' }, { spec: spec });
  ok(r.some(x => x.rule === 'R03' && x.level === 'hard'), '8s 超过竖屏档 6s 上限，应报 R03');
});
t('R03: 未超上限不报', () => {
  const r = C.lintCue({ start: 0, end: 4000, tgt: 'hello there' }, { spec: spec });
  ok(!r.some(x => x.rule === 'R03'), '4s 不应报 R03');
});
t('R06: 行数超过档位上限', () => {
  const r = C.lintCue({ start: 0, end: 2000, tgt: 'one\ntwo\nthree' }, { spec: spec });
  ok(r.some(x => x.rule === 'R06' && x.level === 'hard'), '三行超过竖屏档两行上限，应报 R06');
});
t('R06: 两行不报', () => {
  const r = C.lintCue({ start: 0, end: 2000, tgt: 'one\ntwo' }, { spec: spec });
  ok(!r.some(x => x.rule === 'R06'), '两行不应报 R06');
});
t('R12: 源文长译文过短判疑似缺失', () => {
  const r = C.lintCue({ start: 0, end: 3000, src: '三年之期已到该你了', tgt: 'Ok.' },
    { spec: spec, lang: 'EN' });
  ok(r.some(x => x.rule === 'R12' && x.level === 'soft'), '译文明显偏短应报 R12 存疑');
});
t('R12: 长度充足或源文过短不报', () => {
  const long = C.lintCue({ start: 0, end: 3000, src: '三年之期已到该你了', tgt: 'Three years are up, it is your turn.' },
    { spec: spec, lang: 'EN' });
  ok(!long.some(x => x.rule === 'R12'), '译文长度正常不应报 R12');
  const shortSrc = C.lintCue({ start: 0, end: 3000, src: '好', tgt: 'Ok' }, { spec: spec, lang: 'EN' });
  ok(!shortSrc.some(x => x.rule === 'R12'), '源文过短不参与比例判断');
});

/* ---------------- 外部术语表 ---------------- */
t('parseGlossary: CSV 跳过表头并保留禁用写法', () => {
  const g = C.parseGlossary('源文,定名,禁用写法\n凌天,Lin Tian,Ling Tian;LinTian\n');
  eq(g.length, 1);
  eq(g[0].src, '凌天');
  eq(g[0].expect, 'Lin Tian');
  eq(g[0].bad, ['Ling Tian', 'LinTian']);
});
t('parseGlossary: 无表头 CSV 与 # 注释', () => {
  const g = C.parseGlossary('# 注释行\n凌天,Lin Tian\n# 又一行注释\n阵法,formation\n');
  eq(g.length, 2, '注释行应被忽略');
  eq(g[1].expect, 'formation');
  eq(g[0].bad, [], '未写禁用列时 bad 为空数组');
});
t('parseGlossary: JSON 数组与 terms 包裹', () => {
  eq(C.parseGlossary('[{"src":"凌天","expect":"Lin Tian"}]')[0].expect, 'Lin Tian');
  eq(C.parseGlossary('{"terms":[{"src":"阵法","expect":"formation","bad":"matrix"}]}')[0].bad, ['matrix']);
});
t('parseGlossary: 缺定名的行被丢弃', () => {
  eq(C.parseGlossary('凌天,\n阵法,formation\n').length, 1, '只有源文没有定名的行无效');
});
t('parseGlossary: 重复条目合并禁用写法', () => {
  const g = C.parseGlossary('凌天,Lin Tian,Ling Tian\n凌天,Lin Tian,LingTian\n');
  eq(g.length, 1, '同源文同定名应合并');
  eq(g[0].bad, ['Ling Tian', 'LingTian'], '禁用写法应合并去重');
});
t('R11: 命中禁用写法无需源文即可判硬错误', () => {
  const dict = [{ src: '凌天', expect: 'Lin Tian', bad: ['Ling Tian'] }];
  const r = C.lintCue({ start: 0, end: 2000, tgt: 'Ling Tian, step back.' }, { spec: spec, dict: dict });
  const h = r.filter(x => x.rule === 'R11');
  eq(h.length, 1);
  eq(h[0].level, 'hard');
  ok(h[0].note.indexOf('禁用写法') >= 0, '提示应说明命中的是禁用写法');
  eq(h[0].by, 'blacklist');
});
t('R11: 采用定名时不报', () => {
  const dict = [{ src: '凌天', expect: 'Lin Tian', bad: ['Ling Tian'] }];
  const r = C.lintCue({ start: 0, end: 2000, src: '凌天来了', tgt: 'Lin Tian is here.' },
    { spec: spec, dict: dict });
  ok(!r.some(x => x.rule === 'R11'), '用了定名不应报 R11');
});
t('R11: 源文出现该词而译文未采用定名', () => {
  const dict = [{ src: '凌天', expect: 'Lin Tian', bad: [] }];
  const r = C.lintCue({ start: 0, end: 2000, src: '凌天来了', tgt: 'He is here now.' },
    { spec: spec, dict: dict, lang: 'EN' });
  const h = r.filter(x => x.rule === 'R11');
  eq(h.length, 1, '源文命中且译文无定名，应报一次');
  eq(h[0].by, 'source');
});
t('R11: 同一词命中禁用与源文只报一条', () => {
  const dict = [{ src: '凌天', expect: 'Lin Tian', bad: ['Ling Tian'] }];
  const r = C.lintCue({ start: 0, end: 2000, src: '凌天来了', tgt: 'Ling Tian is here.' },
    { spec: spec, dict: dict, lang: 'EN' });
  eq(r.filter(x => x.rule === 'R11').length, 1, '同一词同一条只报一次');
});

/* ---------------- 配置覆盖 ---------------- */
t('applyOverrides: 阈值覆盖生效且保留档位其他字段', () => {
  const s = C.applyOverrides(C.SPECS.vertical, { maxChar: 50, maxCPS: 20 });
  eq(s.maxChar, 50);
  eq(s.maxCPS, 20);
  eq(s.maxLines, 2, '未覆盖的字段应保持档位默认');
  eq(s.name, C.SPECS.vertical.name, '名称不应被覆盖改写');
});
t('applyOverrides: 拼错的字段进 unknownKeys 且不生效', () => {
  const s = C.applyOverrides(C.SPECS.vertical, { maxChars: 10 });
  eq(s.maxChar, 38, '拼错的键不得改动阈值');
  ok(s.unknownKeys.indexOf('maxChars') >= 0, '未知字段应被记录');
});
t('applyOverrides: 改帧率时按帧数重算毫秒间隙', () => {
  const s = C.applyOverrides(C.SPECS.vertical, { fps: 30 });
  eq(s.minGapFrames, 2);
  eq(s.minGap, Math.round(1000 * 2 / 30), '间隙应按新帧率折算');
});

/* ---------------- 1.1.1 新增：中文规则 / 节奏统计 / 词形相似度 ---------------- */
t('中文档位存在且标注为经验起点', () => {
  ok(C.SPECS.zh_vertical && C.SPECS.manju, '应有两个中文档位');
  ok(C.SPECS.zh_vertical.meta.official === true, '国标出处应标为官方');
  ok(/经验起点/.test(C.SPECS.zh_vertical.meta.note), '字数与 CPS 必须声明为经验起点');
  ok(C.SPECS.manju.minGap === C.minGapFrames(C.SPECS.manju) / C.SPECS.manju.fps * 1000,
    'manju 的 minGap 与 minGapFrames 必须自洽，否则输出会出现「60ms / 2 帧」这种矛盾');
});

t('R16 中文连续重复命中', () => {
  const r = C.lintCue({ start: 0, end: 3000, tgt: '他他他来了。' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(r.some(x => x.rule === 'R16'), '三字重复应命中');
});

t('R16 拟声叠字不误报', () => {
  const r = C.lintCue({ start: 0, end: 3000, tgt: '哈哈哈，你来了。' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(!r.some(x => x.rule === 'R16'), '哈哈哈是拟声词，不该报');
});

t('R17 中文半角标点与省略号写法', () => {
  const half = C.lintCue({ start: 0, end: 3000, tgt: '你快走,别回头。' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(half.some(x => x.rule === 'R17'), '中文后半角逗号应命中');
  const dot3 = C.lintCue({ start: 0, end: 3000, tgt: '他没说完...' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(dot3.some(x => x.rule === 'R17'), '三个点省略号应命中');
  const one = C.lintCue({ start: 0, end: 3000, tgt: '他没说完…' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(one.some(x => x.rule === 'R17'), '单个 U+2026 应命中');
  const good = C.lintCue({ start: 0, end: 3000, tgt: '他没说完……' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(!good.some(x => x.rule === 'R17'), '规范写法的省略号不该报');
});

t('R18 繁简混用只在并现时提示', () => {
  const mix = C.lintCue({ start: 0, end: 3000, tgt: '這这件事还没完。' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(mix.some(x => x.rule === 'R18' && x.level === 'soft'), '简繁并现应出 soft');
  const trad = C.lintCue({ start: 0, end: 3000, tgt: '這件事還沒完。' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(!trad.some(x => x.rule === 'R18'), '全繁体不算混用');
  const simp = C.lintCue({ start: 0, end: 3000, tgt: '这件事还没完。' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(!simp.some(x => x.rule === 'R18'), '全简体不算混用');
});

t('R19 行首行尾标点禁则', () => {
  const head = C.lintCue({ start: 0, end: 3000, tgt: '，等等！你忘了带剑。' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(head.some(x => x.rule === 'R19' && /行首/.test(x.note)), '行首逗号应命中');
  const tail = C.lintCue({ start: 0, end: 3000, tgt: '你忘了带剑（' }, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  ok(tail.some(x => x.rule === 'R19' && /行尾/.test(x.note)), '行尾左括号应命中');
});

t('R20 百分号数值范围推荐浪纹线', () => {
  const s = C.specOf('zh_vertical');
  /* GB/T 15835-2011 允许范围用浪纹线「～」，表格中可用一字线「—」。
     复审 2026-11-27（L2-03）：旧实现把「—」与半角「-」说成同一句"用了连接号"，
     等于把国标允许的写法判成错误。现在「—」放行，半角 / en dash / 全角连字符才报。 */
  const emDash = C.lintCue({ start: 0, end: 3000, tgt: '营收增长了10%—20%。' }, { spec: s, lang: 'ZH' });
  ok(!emDash.some(x => x.rule === 'R20'), '一字线是国标允许的写法，不该报');
  const hyphen = C.lintCue({ start: 0, end: 3000, tgt: '营收增长了10%-20%。' }, { spec: s, lang: 'ZH' })
    .find(x => x.rule === 'R20');
  ok(hyphen && hyphen.level === 'soft', '半角连字符范围应出 soft');
  ok(hyphen.note.indexOf('浪纹线') >= 0 && hyphen.note.indexOf('一字线') >= 0,
    '文案应同时给出浪纹线与一字线两种合规写法');
  const good = C.lintCue({ start: 0, end: 3000, tgt: '营收增长了10%~20%。' }, { spec: s, lang: 'ZH' });
  ok(!good.some(x => x.rule === 'R20'), '浪纹线不该报');
});

t('中文规则在英文目标语下不误触发', () => {
  const r = C.lintCue({ start: 0, end: 5000, tgt: 'He said, hehehe... it is 10%—20%' }, { spec, lang: 'EN' });
  ['R16', 'R17', 'R18', 'R19', 'R20'].forEach(k => ok(!r.some(x => x.rule === k), k + ' 不该在 EN 下触发'));
});

t('guessVariant 不再乱指无关专名', () => {
  eq(C.guessVariant('Ling Tian: you dare?', 'this lord'), '', '无关人名不该被指为变体');
  eq(C.guessVariant('Sherry, you knew it.', 'Shen Ruo'), 'Sherry', '词形相近的错误译法应保留');
});

t('词形相似度工具函数', () => {
  eq(C.editDistance('shen', 'shenruo'), 3);
  eq(C.editDistance('Sherry'.toLowerCase(), 'Shen Ruo'.split(' ')[0].toLowerCase()), 3);
  ok(C.commonRun('sherry', 'shenruo') >= 3, '应共享 She');
  ok(C.commonRun('ling', 'this') < 3, '无关词不该共享 3 连字母');
});

t('rhythmStats 统计可复现', () => {
  const cues = [
    { start: 0, end: 400 }, { start: 450, end: 950 }, { start: 1000, end: 3000 }
  ];
  const s = C.rhythmStats(cues);
  eq(s.cues, 3);
  eq(s.under500, 1, '只有 0.4s 那条算极短，0.5s 不算');
  eq(s.gaps.count, 2);
  eq(s.gaps.minMs, 50);
  eq(s.maxStreak, 3, '三段间隙都小于 250ms，应算连续');
  ok(s.durStdDevMs > 0, '时长不等时标准差应大于 0');
});

t('rhythmStats 空输入不崩', () => {
  const s = C.rhythmStats([]);
  eq(s.cues, 0);
  eq(s.gaps.count, 0);
  eq(s.maxStreak, 0);
});

/* ---------------- 第三方审查回归：1 严重 + 6 警告 ---------------- */
t('审查#1 语言码归一化：zh-CN/zh-Hans/zh_TW 都算中文', () => {
  ['ZH', 'zh', 'zh-CN', 'zh-Hans', 'zh_TW', ' ZH-cn '].forEach(l => ok(C.isZhLang(l), l + ' 应识别为中文'));
  ['EN', 'en-US', 'JA', '', null].forEach(l => ok(!C.isZhLang(l), l + ' 不应识别为中文'));
  eq(C.normLang('zh-Hans'), 'ZH');
  eq(C.normLang('en-US'), 'EN');
});
t('审查#1 R09 对 zh-CN 不误报中文残留', () => {
  const s = C.specOf('zh_vertical');
  const r = C.lintCue({ start: 0, end: 3000, tgt: '你好，世界。' }, { spec: s, lang: 'zh-CN' });
  ok(!r.some(x => x.rule === 'R09'), '中文译文配 zh-CN 不该报残留中文');
});
/* 五审 M-02：CN 是国家码不是语种码，但中文用户天天这么写。以前它被当成「未知拉丁语」，
   中文规则整组不启用、R09 反手把中文标点报成残留汉字，通过率从 33.3% 掉到 0。 */
t('五审 M-02 语言别名 CN 按 ZH 处理，未知语种可判定', () => {
  ok(C.isZhLang('CN'), 'CN 必须当中文处理，否则中文规则整组失效');
  eq(C.normLang('CN'), 'ZH');
  eq(C.normLang('chs'), 'ZH');
  eq(C.resolveLang('CN').alias, 'ZH', '别名要能报出来，CLI 才能提示一句');
  ok(C.resolveLang('ZZ').known === false, '未知语种必须可判定，不能硬着头皮跑');
  ok(C.resolveLang('pt-BR').known && C.resolveLang('pt-BR').lang === 'PT', '带地区写法要落回主码');
  ok(C.KNOWN_LANGS.indexOf('ZH') >= 0 && C.KNOWN_LANGS.indexOf('EN') >= 0);
});
t('审查#2 R16 拟声字不掩盖同条真重复', () => {
  const s = C.specOf('zh_vertical');
  const a = C.lintCue({ start: 0, end: 3000, tgt: '哈哈哈高高高' }, { spec: s, lang: 'ZH' });
  ok(a.some(x => x.rule === 'R16' && x.note.indexOf('高高高') >= 0), '应报后面的真重复');
  const b = C.lintCue({ start: 0, end: 3000, tgt: '哈哈哈' }, { spec: s, lang: 'ZH' });
  ok(!b.some(x => x.rule === 'R16'), '纯拟声字应放过');
});
t('审查#3 R18 跨字对简繁混用也要报', () => {
  const s = C.specOf('zh_vertical');
  ['这個', '我們看这个'].forEach(txt => {
    const r = C.lintCue({ start: 0, end: 3000, tgt: txt }, { spec: s, lang: 'ZH' });
    ok(r.some(x => x.rule === 'R18'), txt + ' 应报简繁混用');
  });
});
t('审查#4 R20 半角连字符范围也要报', () => {
  const s = C.specOf('zh_vertical');
  const a = C.lintCue({ start: 0, end: 3000, tgt: '增长10%-20%' }, { spec: s, lang: 'ZH' });
  ok(a.some(x => x.rule === 'R20'), '10%-20% 应报');
  const b = C.lintCue({ start: 0, end: 3000, tgt: '增长10%~20%' }, { spec: s, lang: 'ZH' });
  ok(!b.some(x => x.rule === 'R20'), '国标推荐的浪纹线应放行');
});
t('审查#5 applyOverrides 非法数值进 invalidKeys 且不生效', () => {
  const s = C.applyOverrides(C.SPECS.vertical, { maxChar: -1, fps: -25, minGap: -80 });
  eq(s.maxChar, C.SPECS.vertical.maxChar, '负阈值不得生效');
  eq(s.fps, C.SPECS.vertical.fps, '负帧率不得生效');
  ok(s.invalidKeys.indexOf('maxChar') >= 0 && s.invalidKeys.indexOf('fps') >= 0, '非法字段应被记录');
  eq(s.unknownKeys, [], '非法数值不是未知字段');
  const z = C.applyOverrides(C.SPECS.vertical, { minGap: 0 });
  eq(z.minGap, 0, 'minGap=0 合法');
  const z2 = C.applyOverrides(C.SPECS.vertical, { minGap: 0, fps: 30 });
  eq(z2.minGap, 0, '显式 minGap=0 不该被 fps 重算覆盖（复审回归）');
});
t('审查#6 R10 在 en-US 下仍生效（复审补充）', () => {
  const s = C.specOf('vertical');
  const r = C.lintCue({ start: 0, end: 3000, tgt: 'hello world' }, { spec: s, lang: 'en-US' });
  ok(r.some(x => x.rule === 'R10'), 'en-US 应走 R10，和 EN 一致');
});

/* ---------------- 深度审查 2026-11-27 回归：8 项已修缺陷 ---------------- */
t('审查#H2 纯中文文件名识别为 ZH（不把中文标点判成 R09 残留）', () => {
  eq(C.detectMeta('06_中文字名.srt').lang, 'ZH', '纯中文文件名切不出 ASCII token，需按 CJK 兜底');
  eq(C.detectMeta('北城恋人 S01E03 EN.srt').lang, 'EN', '有显式 EN 标记时不得被兜底覆盖');
  eq(C.detectMeta('凰归 第12集 id.ass').lang, 'ID', '有显式 id 标记时按语言码识别');
});
t('审查#H3 坏时间码不再被静默丢弃，保留并报 R02', () => {
  const cues = C.parseSubtitle('a.srt', '1\n00:00:01,00X --> 00:00:03,500\n坏时间码\n');
  eq(cues.length, 1, '坏条目必须保留，不能从报告消失');
  ok(cues[0].parseError, '坏条目应打上 parseError 标记');
  ok(C.lintCue(cues[0], { spec }).some(x => x.rule === 'R02' && /无法解析/.test(x.note)), '应报 R02 且说明原因');
});
t('审查#M2 R15 标点分隔的重复词也命中', () => {
  const r = C.lintCue({ start: 0, end: 3000, tgt: 'Lin, Lin you win.' }, { spec, lang: 'EN' });
  ok(r.some(x => x.rule === 'R15'), '逗号分隔的重复词应命中');
  ok(!C.lintCue({ start: 0, end: 3000, tgt: 'Lin, you win.' }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'),
    '正常句不该误报');
});
t('审查#H6 R19 行尾只禁标号前半；行尾半角标点交给 R17', () => {
  /* 独立审查 H-06：上一轮把 , ; : ! ? 收进行尾禁则属越界——GB/T 15834-2011
     只规定「点号不出现在行首、标号前半不出现在行尾」，行尾逗号/问号合法。 */
  const s = C.specOf('zh_vertical');
  ok(!C.lintCue({ start: 0, end: 3000, tgt: '你忘了带剑,' }, { spec: s, lang: 'ZH' }).some(x => x.rule === 'R19'),
    '行尾半角逗号不该判行尾禁则');
  ok(!C.lintCue({ start: 0, end: 3000, tgt: '这是第1章;' }, { spec: s, lang: 'ZH' }).some(x => x.rule === 'R19'));
  ok(C.lintCue({ start: 0, end: 3000, tgt: '你忘了带剑,' }, { spec: s, lang: 'ZH' }).some(x => x.rule === 'R17'),
    '半角标点仍由 R17 以 hard 覆盖，不能漏');
  ok(C.lintCue({ start: 0, end: 3000, tgt: '他说：\u201c' }, { spec: s, lang: 'ZH' }).some(x => x.rule === 'R19'),
    '行尾开引号仍属行尾禁则');
  ok(!C.lintCue({ start: 0, end: 3000, tgt: 'Lin Tian.' }, { spec: s, lang: 'ZH' }).some(x => x.rule === 'R19'),
    '英文专名句点不算中文行尾禁则');
});
t('审查#M4 R17 汉字后单个句点 . 命中，三点省略号提示仍准确', () => {
  const s = C.specOf('zh_vertical');
  const dot = C.lintCue({ start: 0, end: 3000, tgt: '他走了.' }, { spec: s, lang: 'ZH' });
  ok(dot.some(x => x.rule === 'R17'));
  const ell = C.lintCue({ start: 0, end: 3000, tgt: '他没说完...' }, { spec: s, lang: 'ZH' });
  const hit = ell.find(x => x.rule === 'R17');
  ok(hit && hit.note.indexOf('省略号') >= 0, '三点省略号的提示不该退化成普通句点');
});
t('审查#M5 minGap=0 时帧数下限显示与判定一致', () => {
  const z = C.applyOverrides(C.SPECS.vertical, { minGap: 0 });
  eq(z.minGap, 0);
  eq(C.minGapFrames(z), 0, '显式零间隙时帧数必须为 0，不能回落档位默认 2 帧');
  eq(C.minGapFrames(C.SPECS.vertical), 2, '未覆盖时档位帧数不受影响');
});
t('审查#M6 Sheila 不误指为 Shen Ruo，Sherry 仍保留', () => {
  eq(C.guessVariant('Sheila, you knew it.', 'Shen Ruo'), '', '只共享 she 不算相近');
  eq(C.guessVariant('Sherry, you knew it.', 'Shen Ruo'), 'Sherry', '元音骨架一致的译法应保留');
});
t('审查#M1 emoji 按 Unicode 码点计（组合 emoji 拆分，与文档口径一致）', () => {
  eq(C.charLen('👍'), 1);
  eq(C.charLen('👍🏽'), 2, '肤色修饰符是独立码点，文档已显式说明');
  eq(C.charLen('👨‍👩‍👧'), 5, 'ZWJ 家庭 emoji 拆成 5 个码点，文档已显式说明');
});
t('审查#L7 BBC 出处同时给出 co.uk 原链与 com 备用链（不锁死未验证的域名）', () => {
  const m = C.SPECS.bbc.meta;
  ok(/^https:\/\/www\.bbc\.(co\.uk|com)\/accessibility\//.test(m.url), '主链接须是 BBC 官方域');
  ok(/^https:\/\/www\.bbc\.(co\.uk|com)\/accessibility\//.test(m.altUrl || ''), '备用链接须是 BBC 官方域');
  ok(m.url !== m.altUrl, '主备应指向不同域名，避免同时失效时无退路');
});

/* ---------------- 深度订正 2026-11-27 第二轮：畸形输入 fuzz 回归 ---------------- */
t('订正#F1 VTT 的 NOTE / REGION 元数据块不得被当成字幕条目', () => {
  const vtt = 'WEBVTT\n\nNOTE this contains --> arrow\n\nREGION\nid:foo\n--> tricky\n\n1\n00:00:01.000 --> 00:00:03.000\nHi\n';
  const cues = C.parseSubtitle('a.vtt', vtt);
  eq(cues.length, 1, '注释与区域块不是字幕，只有 1 条真字幕');
  eq(cues[0].text, 'Hi');
  const item = { name: 'a.vtt', lang: 'EN', segs: cues.map(c => ({ start: c.start, end: c.end, src: '', tgt: c.text })) };
  const d = C.analyzeItem(item, { spec, dict: [] });
  ok(!d.issues.some(x => x.rule === 'R01' || x.rule === 'R02'), '不得凭空产生空译文 / 时间轴错误');
});
t('订正#F2 SRT 正文中的空行不得截断译文', () => {
  const cues = C.parseSubtitle('a.srt', '1\n00:00:01,000 --> 00:00:03,000\nLine1\n\nLine2\n');
  eq(cues.length, 1);
  eq(cues[0].text, 'Line1\nLine2', '续行应并回上一条，不能静默丢失');
});
t('订正#F3 ASS 残缺 Dialogue 行保留并报 R02（不再静默丢弃）', () => {
  const cues = C.parseSubtitle('a.ass', 'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0\n');
  eq(cues.length, 1, '残缺条目必须留在报告里');
  ok(/列数不足/.test(cues[0].parseError || ''));
  ok(C.lintCue(cues[0], { spec }).some(x => x.rule === 'R02'));
  /* 解析失败的条目只该报格式问题，不能再报「漏译」——否则提示方向是错的（M2）。 */
  ok(!C.lintCue(cues[0], { spec }).some(x => x.rule === 'R01'), '解析失败条目不该同时报 R01');
});
t('r5 ASS 没有 Format 行时，提示不能说成「Format 声明 N 列」', () => {
  /* 文件里根本没有 Format 行，旧文案却写「少于 Format 声明的 10 列」，
     用户会去文件里找一行不存在的东西（复审 2026-11-27 r5）。 */
  const noFmt = C.parseSubtitle('a.ass', 'Dialogue: 0,0:00:01.00,0:00:03.00,Default,Hi.\n');
  ok(/没有 Format 行/.test(noFmt[0].parseError), '应说明文件里没有 Format 行，实得 ' + noFmt[0].parseError);
  ok(!/Format 声明/.test(noFmt[0].parseError), '没有声明时不许说「Format 声明」');
  const withFmt = C.parseSubtitle('b.ass',
    '[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:03.00,Default\n');
  ok(/Format 声明/.test(withFmt[0].parseError), '有声明时应指向 Format 行，实得 ' + withFmt[0].parseError);
});
t('r5 ASS 坏时间码也带 rawLine（README 承诺的 raw 不能只在 SRT 有）', () => {
  const src = '[Events]\nFormat: Layer, Start, End, Style, Text\n' +
    'Dialogue: 0,0:00:1X.00,0:00:03.00,Default,Hi there.\n';
  const cues = C.parseSubtitle('a.ass', src);
  ok(/Dialogue:/.test(cues[0].rawLine || ''), 'rawLine 应是整条 Dialogue 行，实得 ' + JSON.stringify(cues[0].rawLine));
  ok(cues[0].parseError !== '', '前提：这条必须是解析失败');
  const paired = C.pairCues(null, cues);
  ok(/Dialogue:/.test(paired[0].rawLine || ''), 'pairCues 必须透传 rawLine');
});
t('五审 M-01 起止倒置带原因码 TC_ORDER，不再与「时间码解析失败」混为一类', () => {
  const cue = { start: 5000, end: 3000, text: 'Hello there.' };
  const r = C.lintCue(cue, { spec: spec, lang: 'EN' });
  const r02 = r.find(x => x.rule === 'R02');
  ok(!!r02, '结束早于开始应报 R02');
  eq(r02.code, 'TC_ORDER', '原因码应是 TC_ORDER，实得 ' + (r02 && r02.code));
  ok(/结束时间必须晚于开始时间/.test(r02.note), '说明必须指向顺序，实得 ' + (r02 && r02.note));
});
t('五审 M-01 解析失败的原因码要经 pairCues 透传', () => {
  /* 上一轮 pairCues 漏了 parseError，导致提示只能用 NaN 补零描述原因；
     这一轮差点重演：漏 errorCode 时 ASS 列数问题会被说成「毫秒位数写错」。 */
  const cues = C.parseSubtitle('a.ass',
    '[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:03.00,Default\n');
  eq(cues[0].errorCode, 'ASS_COLS', '解析层应给出 ASS_COLS');
  const paired = C.pairCues(null, cues);
  eq(paired[0].errorCode, 'ASS_COLS', 'pairCues 必须透传 errorCode');
  eq(C.lintCue(paired[0], { spec: spec })[0].code, 'ASS_COLS', 'lintCue 产出的 R02 应带上原因码');
});
t('r5 提示语回显原文要截断：300 字重复不许整段回显', () => {
  const cue = { start: 0, end: 20000, tgt: '啊'.repeat(300) };
  const r = C.lintCue(cue, { spec: C.specOf('zh_vertical'), lang: 'ZH' });
  const r16 = r.find(x => x.rule === 'R16');
  ok(!!r16, '300 字单字重复应命中 R16');
  ok(r16 && r16.note.length < 60, 'R16 提示长度应受控，实得 ' + (r16 ? r16.note.length : -1));
  ok(r16 && r16.note.indexOf('…') >= 0, '截断处应有省略号');
  /* 四审 L-10：截断只作用于给人看的提示语，JSON 侧的 text 必须是全文。 */
  ok(r16 && r16.text === '啊'.repeat(300), 'text 应保留完整译文，实得长度 ' + (r16 ? r16.text.length : -1));
});

t('订正#M1 ASS 按 Format 行声明定位列，5 列合法文件不再误判', () => {
  const src = '[Events]\nFormat: Layer, Start, End, Style, Text\n' +
    'Dialogue: 0,0:00:01.00,0:00:03.00,Default,Hello there, this is fine.\n';
  const cues = C.parseSubtitle('a.ass', src);
  eq(cues.length, 1, '5 列合法文件应解析出 1 条');
  eq(cues[0].parseError, '', '不该被判字段不足');
  eq(cues[0].start, 1000);
  eq(cues[0].end, 3000);
  eq(cues[0].text, 'Hello there, this is fine.', 'Text 列之后的逗号属于正文');
});
t('订正#M1 [V4+ Styles] 的 Format 行不干扰事件列', () => {
  const src = '[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Default,Arial,20\n' +
    '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
    'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hi.\n';
  const cues = C.parseSubtitle('b.ass', src);
  eq(cues[0].parseError, '');
  eq(cues[0].text, 'Hi.');
});
t('订正#M1 10 列 ASS 的 Text 含逗号不被截断', () => {
  const src = '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
    'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hello, world, again.\n';
  const cues = C.parseSubtitle('c.ass', src);
  eq(cues[0].text, 'Hello, world, again.', 'Text 列之后的逗号属于正文，不能被当成分隔符');
});
t('四审 L-09 ASS 的 Text 不在最后一列时必须报结构问题，而不是并进正文', () => {
  /* Format 把 Text 写在中间时，它后面还剩几列，没法判断哪一段属于正文。
     旧实现 parts.slice(iT).join(',') 把后续列一起并进正文，字数虚高并误触 R07，
     用户会去改译文而不是修文件结构（四审 2026-11-27 L-09）。 */
  const src = '[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Default,Arial,20\n' +
    '[Events]\nFormat: Layer, Start, End, Style, Text, Name\n' +
    'Dialogue: 0,0:00:01.00,0:00:03.00,Default,' + '这'.repeat(30) + ',CharacterA\n';
  const cues = C.parseSubtitle('a.ass', src);
  eq(cues.length, 1, '这条仍要留在报告里，不能静默丢弃');
  ok(/Text 必须是最后一列/.test(cues[0].parseError), '应指向 Text 位置，实得 ' + cues[0].parseError);
  ok(/第 5 列/.test(cues[0].parseError), '应说出 Text 在第几列，实得 ' + cues[0].parseError);
  const issues = C.lintCue(cues[0], { spec: spec, lang: 'ZH' });
  eq(issues.length, 1, '结构问题只报 R02，实得 ' + JSON.stringify(issues.map(x => x.rule)));
  eq(issues[0].rule, 'R02');
  /* 关键：不许再按并入后的长度去判行宽，否则 30 字正文会被算成 40 字。 */
  ok(!issues.some(x => x.rule === 'R07'), 'Text 非末列不该触发行宽误报');
});
t('订正#M2 解析失败的条目只产出 R02', () => {
  const cues = C.parseSubtitle('d.ass', 'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0\n');
  const issues = C.lintCue(cues[0], { spec });
  eq(issues.length, 1, '只该有 1 条，实得 ' + JSON.stringify(issues.map(x => x.rule)));
  eq(issues[0].rule, 'R02');
  eq(issues[0].level, 'hard');
});
t('订正#M2 解析失败条目跳过内容规则（正文全角也不再报 R13）', () => {
  const cues = C.parseSubtitle('f.srt', '1\n00:00:01,XX --> 00:00:03,000\nＨｅｌｌｏ ２０２４\n');
  eq(cues[0].parseError !== '', true, '前提：这条必须是解析失败');
  const issues = C.lintCue(cues[0], { spec: spec, lang: 'EN' });
  eq(issues.length, 1, '解析失败时内容不可信，只报格式，实得 ' + JSON.stringify(issues.map(x => x.rule)));
  eq(issues[0].rule, 'R02');
});
t('订正#M3 R15 实现不含 lookbehind（Safari <16.4 会整份脚本 SyntaxError）', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../core/index.js'), 'utf8');
  /* 去掉注释再查：注释里可以提 lookbehind，代码里不能有。 */
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const hit = code.split('\n').filter(l => l.indexOf('(?<') >= 0);
  ok(!hit.length, '代码里出现了 lookbehind 语法：' + (hit[0] || '').trim().slice(0, 80));
});
t('订正#R05 同句拆条判硬错误，跨句窄间隙降为存疑', () => {
  const nf = C.specOf('netflix_en');
  const split = C.lintCue({ start: 3050, end: 5000, tgt: 'and then he left.' },
    { spec: nf, lang: 'EN', prev: { start: 1000, end: 3000, text: 'He opened the door,' } });
  ok(split.some(x => x.rule === 'R05' && x.level === 'hard'), '同一句被拆成两条且有窄间隙，应判 hard');
  const cross = C.lintCue({ start: 3050, end: 5000, tgt: 'He left.' },
    { spec: nf, lang: 'EN', prev: { start: 1000, end: 3000, text: 'He opened the door.' } });
  ok(cross.some(x => x.rule === 'R05' && x.level === 'soft'), '上一条已收句，窄间隙只作存疑');
});
t('订正#R10 续行小写不报，上句收句后小写才报', () => {
  const nf = C.specOf('netflix_en');
  const comma = C.lintCue({ start: 3000, end: 5000, tgt: 'and then he left.' },
    { spec: nf, lang: 'EN', prev: { start: 1000, end: 2800, text: 'He opened the door,' } });
  ok(!comma.some(x => x.rule === 'R10'), '逗号续行不该报首字母');
  const ell = C.lintCue({ start: 3000, end: 5000, tgt: 'and then he left.' },
    { spec: nf, lang: 'EN', prev: { start: 1000, end: 2800, text: 'He opened the door...' } });
  ok(!ell.some(x => x.rule === 'R10'), '省略号续行不该报首字母');
  const after = C.lintCue({ start: 3000, end: 5000, tgt: 'and then he left.' },
    { spec: nf, lang: 'EN', prev: { start: 1000, end: 2800, text: 'He opened the door.' } });
  ok(after.some(x => x.rule === 'R10'), '上句已收句却仍小写，应报');
  const second = C.lintCue({ start: 3000, end: 5000, tgt: 'he left.' }, { spec: nf, lang: 'EN', prev: null });
  ok(second.some(x => x.rule === 'R10'), '首条没有上一条时仍按常规要求大写');
});

/* ---------------- 版本号单一来源 ---------------- */
t('VERSION 与 package.json 一致', () => {
  const pkg = require('../package.json');
  eq(C.VERSION, pkg.version, 'core 版本号应取自 package.json，不得各自硬编码');
});
t('演示页页脚版本号与 package.json 一致', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
  ok(html.indexOf('v' + require('../package.json').version) >= 0,
    'index.html 页脚版本号落后于 package.json，改版本时须同步（本断言用于兜住漏改）');
});
t('浏览器环境 VERSION 不再回落 0.0.0', () => {
  /* 独立审查 M-04：旧实现只靠 require 取版本，浏览器里恒为 0.0.0，演示页导出的 JSON 带错版本。
     现在从 <html data-locagate-version> 读，并断言它与 package.json 一致。 */
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const pkg = require('../package.json');
  const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
  const attr = (html.match(/data-locagate-version="([^"]+)"/) || [])[1];
  eq(attr, pkg.version, 'index.html 的 data-locagate-version 必须等于 package.json 版本');
  const sandbox = { console: console, document: { documentElement: { getAttribute: () => attr } } };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../core/index.js'), 'utf8'), sandbox);
  eq(sandbox.LocaCore.VERSION, pkg.version, '浏览器端 VERSION 必须等于 package.json 版本');
});
t('浏览器无 data-locagate-version 时回落 unknown 而非 0.0.0', () => {
  /* 六审 L-08：第三方嵌入没设属性时，'0.0.0' 是假的合法版本号，会混进导出的 JSON；
     'unknown' 明确表示未知，便于下游识别。 */
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const sandbox = { console: console, document: { documentElement: { getAttribute: () => null } } };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../core/index.js'), 'utf8'), sandbox);
  eq(sandbox.LocaCore.VERSION, 'unknown', '无版本属性时必须回落 unknown');
});

/* ---------------- 2026-11-27 独立审查回归 ---------------- */

t('审查#H5 负时间码不被静默纠正，判 R02', () => {
  const cues = C.parseSRT('1\n-00:00:01,000 --> 00:00:03,000\nHello');
  eq(cues.length, 1, '条目必须保留');
  ok(!!cues[0].parseError, '负号必须导致解析失败，不能抠出 00:00:01,000 当合法起点');
  ok(C.lintCue(cues[0], { spec }).some(x => x.rule === 'R02'));
});
t('审查#H5 越界分秒判非法', () => {
  ok(!isFinite(C.parseSRT('1\n00:99:99,999 --> 00:99:99,999\nX')[0].start), '分/秒超 59 必须判非法');
});
t('审查#H5 正常时间码与坐标参数不受影响', () => {
  const c = C.parseSRT('1\n00:00:01,000 --> 00:00:03,500\nHello');
  ok(c[0].start === 1000 && c[0].end === 3500 && !c[0].parseError);
  ok(!C.parseSRT('1\n00:00:01,000 --> 00:00:03,500 X1:40 X2:600 Y1:20 Y2:50\nHi')[0].parseError,
    'SRT 坐标参数是合法写法，不能判失败');
});
t('审查#M1 定名大小写不一致给 soft，不静默通过', () => {
  const dict = [{ src: '凌天', expect: 'Lin Tian', ban: [] }];
  const low = C.lintCue({ start: 0, end: 2000, src: '凌天，你以为我怕？', tgt: 'lin tian, do you think I am afraid?' },
    { spec, lang: 'EN', dict });
  ok(low.some(x => x.rule === 'R11' && x.level === 'soft'), '小写定名必须提示，且是 soft');
  ok(!C.lintCue({ start: 0, end: 2000, src: '凌天', tgt: 'Lin Tian, do you think I am afraid?' },
    { spec, lang: 'EN', dict }).some(x => x.rule === 'R11'), '正确大小写不该报');
});
t('审查#M2 术语比较做 NFC 归一化', () => {
  const dict = [{ src: '咖啡', expect: 'café', ban: [] }];
  ok(!C.lintCue({ start: 0, end: 2000, src: '咖啡', tgt: 'cafe\u0301 noir' }, { spec, lang: 'EN', dict })
    .some(x => x.rule === 'R11'), 'NFD 写法与 NFC 定名必须视为同一个词');
});
t('审查#L1 R20 文案用全角浪纹线，且已写～不报', () => {
  const z = C.specOf('zh_vertical');
  const hit = C.lintCue({ start: 0, end: 3000, tgt: '增长 10%-20%' }, { spec: z, lang: 'ZH' }).find(x => x.rule === 'R20');
  ok(hit && hit.note.indexOf('\uFF5E') >= 0, 'GB/T 15835 的浪纹线是 U+FF5E「～」，文案不能写半角 ~');
  ok(!C.lintCue({ start: 0, end: 3000, tgt: '增长 10%\uFF5E20%' }, { spec: z, lang: 'ZH' }).some(x => x.rule === 'R20'),
    '已经写了浪纹线不该报');
});
t('审查#L3 行首省略号在条内断行时提示（soft）', () => {
  const z = C.specOf('zh_vertical');
  const r = C.lintCue({ start: 0, end: 3000, tgt: '他走了\n……就这样走了' }, { spec: z, lang: 'ZH' });
  ok(r.some(x => x.rule === 'R19' && x.level === 'soft'), '省略号被断到第二行行首应提示，但不算 hard');
});

/* ---------------- 2026-11-27 第二轮复审回归（H2-01 / H2-02 / L2-02 / L2-03） ---------------- */

t('复审#H2-02 两位毫秒按位数换算，不再整条判坏', () => {
  const c = C.parseSRT('1\n00:00:01,50 --> 00:00:03,50\nHi');
  eq(c.length, 1);
  eq(c[0].start, 1500, '两位毫秒 50 应换算为 500ms');
  eq(c[0].end, 3500);
  ok(!c[0].parseError, '两位毫秒是旧工具常见写法，旧版能读，不能因收紧而判坏');
  const one = C.parseSRT('1\n00:00:01,5 --> 00:00:03,5\nHi')[0];
  eq(one.start, 1500, '一位毫秒同样按位数换算');
  const vtt = C.parseVTT('WEBVTT\n\n00:01.50 --> 00:03.50\nHi')[0];
  eq(vtt.start, 1500, 'VTT 短格式 + 两位毫秒也要能读');
});
t('复审#H2-02 四位毫秒仍然拒绝，硬判据不回退', () => {
  const c = C.parseSRT('1\n00:00:01,5000 --> 00:00:03,5000\nHi')[0];
  ok(!!c.parseError, '四位毫秒不是合法时间码');
  ok(!isFinite(C.parseSRT('1\n00:00:01,000 --> 00:00:99,000\nHi')[0].end), '秒超 59 仍判非法');
});
t('复审#H2-01 时间码坏掉时提示的是真实原因，不是 0→0', () => {
  const c = C.parseSRT('1\n00:00:01,50X --> 00:00:03,50\nHi')[0];
  const r = C.lintCue(c, { spec });
  const hit = r.find(x => x.rule === 'R02');
  ok(!!hit, '坏时间码必须报 R02');
  ok(hit.note.indexOf('无法解析') >= 0, '文案必须说"无法解析"');
  ok(hit.note.indexOf('00:00:01,50X') >= 0, '必须原样回显出问题的那一行，用户才知道改哪里');
  ok(hit.note.indexOf('00:00:00,000') < 0, '不能拿 NaN 补零后的 0 去描述原因');
  ok(hit.note.indexOf('毫秒') >= 0, '要给出可照抄的正确写法');
  eq(c.rawTc, '00:00:01,50X --> 00:00:03,50', '原始时间码行必须保留在 cue 上供报告端使用');
});
t('复审#L2-02 强调性重复（very / really）不再报 R15', () => {
  ['It was very, very cold.', 'It was really, really hard.', 'I am so, so sorry.',
    'That is completely, completely wrong.'].forEach(txt => {
    ok(!C.lintCue({ start: 0, end: 3000, tgt: txt }, { spec, lang: 'EN' }).some(x => x.rule === 'R15'),
      '强调性重复不该报：' + txt);
  });
  ok(C.lintCue({ start: 0, end: 3000, tgt: 'Lin Tian Lin Tian is here.' }, { spec, lang: 'EN' })
    .some(x => x.rule === 'R15'), '复制粘贴残留仍要报');
});
t('复审#L2-03 en dash / 全角连字符判"应用浪纹线或一字线"', () => {
  const z = C.specOf('zh_vertical');
  ['增长 10%–20%', '增长 10%－20%'].forEach(txt => {
    const hit = C.lintCue({ start: 0, end: 3000, tgt: txt }, { spec: z, lang: 'ZH' }).find(x => x.rule === 'R20');
    ok(!!hit && hit.note.indexOf('一字线') >= 0, txt + ' 应报且给出两种合规写法');
  });
});

t('复审#L2-02 法语省音与反身代词不产生假重复', () => {
  /* 真实法语语料实测：`affiliés\ns'intéressent` 被 \b 切成 "s s"；`vous vous levez`
     是合法反身结构。两条都属稳定误报，已修。 */
  const elision = C.lintCue({ start: 0, end: 3000, tgt: "Je doute que nos affiliés\ns'intéressent à un vieux navire," },
    { spec, lang: 'FR' });
  ok(!elision.some(x => x.rule === 'R15'), '跨行省音 s 不能当成重复词');
  const reflex = C.lintCue({ start: 0, end: 3000, tgt: 'Vous vous levez tôt.' }, { spec, lang: 'FR' });
  ok(!reflex.some(x => x.rule === 'R15'), '法语反身代词 vous vous 不该报');
  const real = C.lintCue({ start: 0, end: 3000, tgt: 'Lin Tian Lin Tian is here.' }, { spec, lang: 'EN' });
  ok(real.some(x => x.rule === 'R15'), '专名重复仍要报');
  const xline = C.lintCue({ start: 0, end: 3000, tgt: 'It was really,\nreally cold.' }, { spec, lang: 'EN' });
  ok(!xline.some(x => x.rule === 'R15'), '强调副词跨行重复也不该报');
});

/* ---------------- 六审独立审查：A1–A6 ---------------- */
t('六审A1 非拉丁术语不被 norm 抹空：韩文禁用写法不误报任意译文', () => {
  const spec = C.SPECS.vertical;
  const r = C.lintCue({ start: 0, end: 2000, src: 'x', tgt: 'Hello there' },
    { spec, lang: 'KO', dict: [{ src: 'x', expect: 'Y', bad: ['안녕'] }] });
  ok(!r.some(x => x.rule === 'R11' && x.by === 'blacklist'), '译文不含韩文禁用词不该报 R11');
});

t('六审A1b 日文定名走 source 对齐而不是静默通过', () => {
  const spec = C.SPECS.vertical;
  const r = C.lintCue({ start: 0, end: 2000, src: 'こんにちは', tgt: 'Hello' },
    { spec, lang: 'JA', dict: [{ src: 'こんにちは', expect: 'こんにちは' }] });
  ok(r.some(x => x.rule === 'R11' && x.by === 'source'), '日文定名未采用应报 source 类，不再静默');
});

t('六审A2 analyzeItem 穿透 seg 保留 parseError 原因码', () => {
  const spec = C.SPECS.vertical;
  const cues = C.pairCues(null, C.parseSRT('1\n00:99:99,999 --> 00:00:02,000\nHi'));
  const g = C.groupForReview(cues, { spec, dict: [], lang: 'EN' });
  const out = C.analyzeItem(g[0], { spec, dict: [], semantic: false }).issues;
  ok(out.some(x => x.rule === 'R02' && x.code === 'TC_PARSE'), '重算后原因码不该退化成 TC_ORDER');
});

t('六审A3 minDur 可覆盖且真的影响判定（短条出 soft）', () => {
  const spec = C.applyOverrides(C.SPECS.vertical, { minDur: 3000 });
  ok(spec.invalidKeys.length === 0, 'minDur 是合法覆盖项');
  const r = C.lintCue({ start: 0, end: 500, src: 'Hi', tgt: 'Hi' }, { spec, lang: 'EN' });
  ok(r.some(x => x.rule === 'R02' && x.code === 'DUR_TOO_SHORT' && x.level === 'soft'), '短条应出 soft 提示');
});

t('六审A4 minGapFrames 允许显式 0', () => {
  const spec = C.applyOverrides(C.SPECS.vertical, { minGapFrames: 0 });
  ok(spec.minGapFrames === 0 && spec.invalidKeys.length === 0, '0 帧间隙是显式合法值');
});

t('六审A5 SRT 正文里的纯数字行不再被当序号吞掉', () => {
  const cues = C.parseSRT('1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2024\n');
  ok(cues.length === 1 && /2024/.test(cues[0].text), '结尾纯数字应并入上一条正文');
});

t('六审A6 detectMeta 识别 IT', () => {
  const m = C.detectMeta('S01E03 IT.srt');
  ok(m.lang === 'IT', 'IT 是 KNOWN_LANGS 成员，文件名识别不该漏');
});

/* ---------------- 输出 ---------------- */
console.log('\nLocaGate Core ' + C.VERSION + ' 单测');
console.log('  通过 ' + pass + ' / 共 ' + (pass + fail));
if (fail) {
  fails.forEach(f => console.log('  ✗ ' + f.name + ' → ' + f.msg));
  process.exit(1);
}
console.log('  全部通过');
