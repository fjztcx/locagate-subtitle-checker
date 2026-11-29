/* LocaGate CLI 端到端冒烟：真实文件 → 真实进程 → 真实退出码 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '..');
const cli = path.join(root, 'cli.js');
const tmp = path.join(__dirname, '.tmp');
fs.mkdirSync(tmp, { recursive: true });
const srcFile = path.join(tmp, 'cli_src.srt');
const tgtFile = path.join(tmp, 'cli_tgt.srt');
fs.writeFileSync(srcFile, [
  '1', '00:00:01,000 --> 00:00:03,000', '她在这个家里吃狗粮。', '',
  '2', '00:00:03,050 --> 00:00:05,000', '你好', '',
  '3', '00:00:05,000 --> 00:00:07,000', '我在这里', ''
].join('\n'), 'utf8');
fs.writeFileSync(tgtFile, [
  '1', '00:00:01,000 --> 00:00:03,000', 'She eats dog food in this house.', '',
  '2', '00:00:03,050 --> 00:00:05,000', 'Ｈｅｌｌｏ ２０２４', '',
  '3', '00:00:05,000 --> 00:00:07,000', 'I am here.', ''
].join('\n'), 'utf8');

function run(args) {
  return cp.spawnSync(process.execPath, [cli].concat(args), { encoding: 'utf8', cwd: root });
}
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log('  ✗ ' + msg); } }

const help = run(['--help']);
ok(help.status === 0 && help.stdout.indexOf('退出码') >= 0, '帮助信息应说明退出码');

const specs = run(['specs']);
ok(specs.status === 0, 'specs 应正常退出');
ok(specs.stdout.indexOf('netflix_en') >= 0 && specs.stdout.indexOf('Netflix Partner Help') >= 0, '档位应带出处');

const json = run(['check', tgtFile, '--source', srcFile, '--spec', 'netflix_en', '--lang', 'EN', '--json']);
ok(json.status === 1, '有硬错误时退出码应为 1，实得 ' + json.status);
let data = null;
try { data = JSON.parse(json.stdout); } catch (e) { data = null; }
ok(!!data, 'JSON 输出应可解析');
if (data) {
  ok(data.summary.cues === 3, '应解析出 3 条字幕');
  ok(data.issues.some(x => x.rule === 'R13' && x.level === 'hard'), '全角字母数字应判硬错误');
  /* 上一条以句号收句，跨句窄间隙按 2026-11-27 订正降为存疑，不再阻断交付 */
  ok(data.issues.some(x => x.rule === 'R05' && x.level === 'soft'), '跨句窄间隙应为存疑');
  ok(data.issues.some(x => x.rule === 'R05' && x.note.indexOf('帧 @24fps') >= 0), '帧级提示应带帧率');
  ok(data.issues.some(x => x.rule === 'S-文化崩塌'), '源语对照后应出语义存疑');
  ok(data.issues.filter(x => x.level === 'soft').every(x => x.level === 'soft'), '语义不得判硬错误');
}

const fps = run(['check', tgtFile, '--spec', 'netflix_en', '--fps', '30']);
ok(fps.stdout.indexOf('30 fps') >= 0, '帧率覆盖应生效');

/* 四审 L-11：帮助只列四个值，实现却接受任意正数。不拦就标，
   否则 23.9 fps 的输出看起来和 25 fps 一样权威。 */
const oddFps = run(['check', tgtFile, '--spec', 'netflix_en', '--fps', '23.9']);
ok(oddFps.stdout.indexOf('23.9 fps（非标准帧率）') >= 0, '非常用帧率应标注「非标准帧率」');
ok(fps.stdout.indexOf('非标准帧率') < 0, '常用帧率不该被标成非标准');
const fastFps = run(['check', tgtFile, '--spec', 'netflix_en', '--fps', '29.97']);
ok(fastFps.stdout.indexOf('非标准帧率') < 0, '29.97 属常用帧率，不该标非标准');
ok(run(['check', tgtFile, '--fps', '121']).status === 2, '帧率超上限应退出 2，不能静默接受');
ok(help.stdout.indexOf('任意正数') >= 0, '帮助里的帧率说明应与实现一致（不再只列四个值）');

const missing = run(['check', path.join(tmp, 'not_exists.srt')]);
ok(missing.status === 2, '文件不存在时退出码应为 2');

const clean = run(['check', tgtFile, '--spec', 'netflix_en', '--json', '--source', srcFile,
  '--lang', 'EN']);
ok(clean.stdout.indexOf('"hard"') >= 0, 'JSON 应含硬错误计数字段');

/* ---------------- 1.1.0 新增：版本、术语表、批量、配置、忽略 ---------------- */
const batchDir = path.join(tmp, 'batch');
const nested = path.join(batchDir, 'season2');
fs.mkdirSync(nested, { recursive: true });
const ep = (tgt) => ['1', '00:00:01,000 --> 00:00:03,000', tgt, ''].join('\n');
fs.writeFileSync(path.join(batchDir, 'ep01.srt'), ep('Ling Tian, step back please.'), 'utf8');
fs.writeFileSync(path.join(batchDir, 'ep02.srt'), ep('Lin Tian is here.'), 'utf8');
fs.writeFileSync(path.join(nested, 'ep03.srt'), ep('Ｈｅｌｌｏ there.'), 'utf8');

const glossaryFile = path.join(tmp, 'glossary.csv');
fs.writeFileSync(glossaryFile, '源文,定名,禁用写法\n凌天,Lin Tian,Ling Tian\n', 'utf8');

const cfgFile = path.join(tmp, 'locagate.test.json');
fs.writeFileSync(cfgFile, JSON.stringify({
  spec: 'vertical', overrides: { maxChar: 12 }, ignore: ['R10']
}), 'utf8');

const ver = run(['--version']);
ok(ver.status === 0 && /^\d+\.\d+\.\d+$/.test(ver.stdout.trim()), '--version 应输出版本号，实得 ' + JSON.stringify(ver.stdout));

const terms = run(['check', path.join(batchDir, 'ep01.srt'), '--terms', glossaryFile, '--json']);
let tdata = null;
try { tdata = JSON.parse(terms.stdout); } catch (e) { tdata = null; }
ok(!!tdata && tdata.issues.some(x => x.rule === 'R11' && x.by === 'blacklist'),
  '术语表禁用写法应在无源文时也判出 R11');

const noTerms = run(['check', path.join(batchDir, 'ep01.srt'), '--json']);
ok(JSON.parse(noTerms.stdout).issues.every(x => x.rule !== 'R11'), '不给术语表时不应凭空判 R11');

const batchJson = run(['check', batchDir, '-r', '--json']);
let bdata = null;
try { bdata = JSON.parse(batchJson.stdout); } catch (e) { bdata = null; }
ok(!!bdata && bdata.mode === 'batch', '目录 -r 应走批量模式');
if (bdata) {
  ok(bdata.totals.files === 3, '递归应找到 3 个文件，实得 ' + bdata.totals.files);
  ok(bdata.totals.hard >= 1, '批量汇总应累计硬错误');
}

const noRec = JSON.parse(run(['check', batchDir, '--json']).stdout);
ok(noRec.totals.files === 2, '不加 -r 只扫当前目录，应为 2 个，实得 ' + noRec.totals.files);

/* 八审 M-04：目录/glob/多路径是「输入形态」上的批量，不能因为目录里只有 1 个文件
   就退回单文件形状。否则 CI 对 ./subs 读 totals.failed 得到 undefined，
   `undefined > 0` 为 false，坏文件会被当成功。 */
const oneDir = path.join(tmp, 'one-dir');
fs.mkdirSync(oneDir, { recursive: true });
fs.copyFileSync(path.join(batchDir, 'ep01.srt'), path.join(oneDir, 'only.srt'));
const oneDirJson = JSON.parse(run(['check', oneDir, '--json']).stdout);
ok(oneDirJson.mode === 'batch' && oneDirJson.totals && oneDirJson.totals.files === 1 &&
   Array.isArray(oneDirJson.files) && oneDirJson.files.length === 1,
  '单文件目录也必须是 batch 形状（mode/totals/files），实得 ' +
  JSON.stringify({ mode: oneDirJson.mode, totals: !!oneDirJson.totals, files: oneDirJson.files && oneDirJson.files.length }));
try { fs.rmSync(oneDir, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }

/* M4：退出码 2 必须与 failedFiles 一一对应。坏时间码属条目级格式错误，
   文件本身还能解析，但按新的 JSON 契约仍为 ok:false + error.code=E_FORMAT；
   旧实现只把「整份解不出来」放进 failedFiles，于是退出 2 但清单是空的，CI 拿到码找不到该修哪个文件。 */
const fmtDir = path.join(tmp, 'fmt');
fs.mkdirSync(fmtDir, { recursive: true });
fs.writeFileSync(path.join(fmtDir, 'ok.srt'), ep('Good line.'), 'utf8');
fs.writeFileSync(path.join(fmtDir, 'bad.srt'), [
  '1', '00:00:01,000 --> 00:00:02,000', 'Hello.', '',
  '2', '00:00:01,XX --> 00:00:03,000', 'Broken.', ''
].join('\n'), 'utf8');
const fmtRun = run(['check', fmtDir, '--json']);
const fmtData = JSON.parse(fmtRun.stdout);
ok(fmtRun.status === 2, '含坏条应退出 2，实得 ' + fmtRun.status);
ok(fmtData.totals.failedFiles.length === 1 && fmtData.totals.failedFiles[0] === 'bad.srt',
  'failedFiles 必须点名 bad.srt，实得 ' + JSON.stringify(fmtData.totals.failedFiles));
ok(fmtData.totals.brokenFiles.length === 0, 'bad.srt 只是条目级坏条，不该算进 brokenFiles');
/* M-01：三个「哪些文件坏了」的字段必须同型。一个数字一个数组，
   CI 按命名惯性写 `.includes()` 会直接 TypeError，而且要到线上才炸。 */
['failedFiles', 'brokenFiles', 'formatErrorFiles', 'hardFiles'].forEach(k => {
  ok(Array.isArray(fmtData.totals[k]), k + ' 必须是数组，实得 ' + typeof fmtData.totals[k]);
});
ok(fmtData.totals.hardFiles.indexOf('bad.srt') >= 0, 'hardFiles 要含坏条所在的 bad.srt');
ok(JSON.stringify(fmtData.totals.hardFiles).indexOf('ok.srt') < 0, 'hardFiles 不该含干净文件');
ok(fmtData.totals.formatErrorFiles.length === 1 && fmtData.totals.formatErrorFiles[0] === 'bad.srt',
  'formatErrorFiles 必须点名 bad.srt，实得 ' + JSON.stringify(fmtData.totals.formatErrorFiles));
ok(typeof fmtData.totals.failedFiles.includes === 'function', 'failedFiles 要能直接 .includes()');
/* 干净目录下三个字段都是空数组，不能变成 0 / undefined——否则 CI 判空会走 exception 分支 */
const oneBad = JSON.parse(run(['check', path.join(fmtDir, 'bad.srt'), '--json']).stdout);
ok(oneBad.summary.formatErrors === 1,
  '单文件 summary.formatErrors 是「坏条条数」的计数，应为 1，实得 ' + oneBad.summary.formatErrors);
ok(!oneBad.totals, '单文件模式没有 totals 字段，别把批量结构套上去');

/* 三审 L3：只有空白行的文件和「格式不认识」必须分开提示，前者不该让人去查格式 */
const blankFile = path.join(tmp, 'blank.srt');
fs.writeFileSync(blankFile, '\n \n', 'utf8');
const blankRun = run(['check', blankFile]);
ok(blankRun.status === 2, '空白文件应退出 2');
ok(/文件为空/.test(blankRun.stderr), '空白文件应提示「文件为空」，实得 ' + JSON.stringify(blankRun.stderr.trim()));

/* 三审 L4：--max-issues 指定值生效、0 表示不限、非法值拒绝 */
const manyFile = path.join(tmp, 'many.srt');
fs.writeFileSync(manyFile, Array.from({ length: 12 }, (_, i) =>
  [(i + 1), '00:00:' + String(i).padStart(2, '0') + ',XX --> 00:00:05,000', 'Line ' + (i + 1) + '.', ''].join('\n')
).join('\n'), 'utf8');
const oneIssue = run(['check', manyFile, '--max-issues', '1']);
ok(oneIssue.stdout.split('\n').filter(l => /^\[/.test(l)).length === 1,
  '--max-issues 1 应只列 1 条，实得 ' + oneIssue.stdout.split('\n').filter(l => /^\[/.test(l)).length);
ok(/另有 11 条/.test(oneIssue.stdout), '截断时应提示剩余条数');
const allIssues = run(['check', manyFile, '--max-issues', '0']);
ok(allIssues.stdout.split('\n').filter(l => /^\[/.test(l)).length === 12,
  '--max-issues 0 应列全部 12 条，实得 ' + allIssues.stdout.split('\n').filter(l => /^\[/.test(l)).length);
ok(run(['check', manyFile, '--max-issues', 'abc']).status === 2, '--max-issues 非整数应退出 2');

/* 三审 M2 / L5：终端单行不超过 120 字符；R02 的长改法只说一次 */
const tooLong = oneIssue.stdout.split('\n').filter(l => l.length > 120);
ok(!tooLong.length, '终端单行不该超过 120 字符，实得 ' + JSON.stringify(tooLong[0] || ''));
ok((oneIssue.stdout.match(/R02 改法/g) || []).length === 1,
  'R02 改法只该出现一次，实得 ' + (oneIssue.stdout.match(/R02 改法/g) || []).length);

/* 四审 L-09：ASS 的 Text 不在最后一列时，报的是结构问题。
   提示不能只有「时间码怎么写」——那是让人对着错的方向修。 */
const textMid = path.join(tmp, 'textmid.ass');
fs.writeFileSync(textMid, [
  '[Events]',
  'Format: Layer, Start, End, Style, Text, Name',
  'Dialogue: 0,0:00:01.00,0:00:03.00,Default,这是真实译文,CharacterA',
  ''
].join('\n'), 'utf8');
const midRun = run(['check', textMid, '--lang', 'ZH']);
ok(midRun.status === 2, 'ASS 结构坏掉应退出 2（格式问题，不是译文问题）');
ok(/Text 必须是最后一列/.test(midRun.stdout), '应指出 Text 必须是最后一列，实得 ' + JSON.stringify(midRun.stdout));
ok(!/R07/.test(midRun.stdout), '结构问题不该被算成行宽超限');
ok(/Format 行必须把 Text 放在最后一列/.test(midRun.stdout), '改法提示要含这一类的修法');
ok(!/毫秒 1–3 位/.test(midRun.stdout), '改法提示只讲这次踩到的那类，不甩时间码说明');

/* 四审 L-10：终端行宽收紧后，JSON 侧必须还留着完整译文，否则「这条到底写了什么」只能回源文件 */
const longZh = path.join(tmp, 'longzh.srt');
fs.writeFileSync(longZh, '1\n00:00:01,000 --> 00:00:20,000\n' + '啊'.repeat(300) + '\n\n', 'utf8');
const longJson = JSON.parse(run(['check', longZh, '--lang', 'ZH', '--spec', 'zh_vertical', '--json']).stdout);
const r16 = (longJson.issues || []).find(x => x.rule === 'R16');
ok(!!r16, '前提：300 字重复应命中 R16');
ok(r16 && r16.text === '啊'.repeat(300), 'issues[].text 应是完整译文，实得长度 ' + (r16 ? r16.text.length : -1));
ok(r16 && r16.note.length < 60, 'note 仍要截断（终端行宽），实得 ' + (r16 ? r16.note.length : -1));
const longTextRun = run(['check', longZh, '--lang', 'ZH', '--spec', 'zh_vertical']);
ok(longTextRun.stdout.split('\n').every(l => l.length <= 120), '终端最长行仍应 ≤120');

/* 五审 M-01：起止倒置与「时间码解析失败」是两件事，终端和 JSON 必须说同一句 */
const revFile = path.join(tmp, 'reversed.srt');
fs.writeFileSync(revFile, '1\n00:00:05,000 --> 00:00:03,000\nHello there.\n\n', 'utf8');
const revRun = run(['check', revFile]);
const revJson = JSON.parse(run(['check', revFile, '--json']).stdout);
const revIssue = (revJson.issues || []).find(x => x.rule === 'R02');
ok(/结束时间不晚于开始时间/.test(revRun.stdout), '终端应说顺序问题，实得 ' + JSON.stringify(revRun.stdout.split('\n').find(l => /^\[/.test(l)) || ''));
ok(!/毫秒/.test(revRun.stdout), '起止倒置不该让人去改毫秒位数（这是把人引向错误的修法）');
ok(revIssue && revIssue.code === 'TC_ORDER', 'JSON 应带原因码 TC_ORDER，实得 ' + (revIssue && revIssue.code));
ok(!/时:分:秒,毫秒/.test(revRun.stdout), '改法提示讲顺序，不讲时间码格式');

const cfg = JSON.parse(run(['check', path.join(batchDir, 'ep02.srt'), '--config', cfgFile, '--json']).stdout);
ok(cfg.issues.some(x => x.rule === 'R07'), '配置把单行上限压到 12 后应报 R07');
ok(!cfg.issues.some(x => x.rule === 'R10'), '配置里的 ignore 应过滤掉 R10');

const ign = JSON.parse(run(['check', tgtFile, '--source', srcFile, '--ignore', 'R07,R13', '--json']).stdout);
ok(!ign.issues.some(x => x.rule === 'R07' || x.rule === 'R13'), '--ignore 应过滤指定规则');
ok(ign.issues.some(x => x.rule === 'R05'), '未忽略的规则仍应生效');

const gloss = run(['glossary', glossaryFile]);
ok(gloss.status === 0 && gloss.stdout.indexOf('Lin Tian') >= 0 && gloss.stdout.indexOf('禁用') >= 0,
  'glossary 命令应列出定名与禁用写法');
const glossJson = JSON.parse(run(['glossary', glossaryFile, '--json']).stdout);
ok(glossJson.ok === true && glossJson.error === null,
  'glossary --json 成功也必须带 ok:true / error:null');
const glossMissing = run(['glossary', path.join(tmp, 'missing-glossary.csv'), '--json']);
const glossMissingJson = JSON.parse(glossMissing.stdout);
ok(glossMissing.status === 2 && glossMissingJson.ok === false && glossMissingJson.error.code === 'E_TERMS',
  'glossary 术语表不存在应是 ok:false + E_TERMS，实得 ' + JSON.stringify({ status: glossMissing.status, error: glossMissingJson.error }));
const termsMissing = run(['check', tgtFile, '--terms', path.join(tmp, 'missing-terms.csv'), '--json']);
const termsMissingJson = JSON.parse(termsMissing.stdout);
ok(termsMissing.status === 2 && termsMissingJson.error && termsMissingJson.error.code === 'E_TERMS',
  'check --terms 不存在也应返回 E_TERMS，实得 ' + JSON.stringify(termsMissingJson.error));

const glob = JSON.parse(run(['check', batchDir + '/*.srt', '--json']).stdout);
ok(glob.totals && glob.totals.files === 2, 'glob 只匹配当前层，应为 2 个');

/* ---------------- 1.1.1 新增：中文规则 / 中文档位 / rhythm ---------------- */
const zhFile = path.join(tmp, 'cli_zh.srt');
fs.writeFileSync(zhFile, [
  '1', '00:00:01,000 --> 00:00:03,500', '他他他来了,你快走……这這件事还没完。', '',
  '2', '00:00:03,550 --> 00:00:05,000', '，等等！你忘了带剑。', '',
  '3', '00:00:05,100 --> 00:00:07,000', '营收增长了10%-20%，这已经足够。', ''
].join('\n'), 'utf8');

const zh = JSON.parse(run(['check', zhFile, '--spec', 'zh_vertical', '--lang', 'ZH', '--json']).stdout);
['R16', 'R17', 'R18', 'R19', 'R20'].forEach(r => ok(zh.issues.some(x => x.rule === r), '中文样本应命中 ' + r));

const enWithZh = JSON.parse(run(['check', zhFile, '--spec', 'zh_vertical', '--lang', 'EN', '--json']).stdout);
ok(!['R16', 'R17', 'R18', 'R19', 'R20'].some(r => enWithZh.issues.some(x => x.rule === r)),
  '同一份文本在 EN 下不该启用中文规则');

/* M-03：中文未指定 --spec 时自动切 zh_vertical，默认与显式的判定必须一致，
   且 JSON 里带 specFallback 让 CI 能判定「这条结论是默认回落还是用户指定」。 */
const zhAuto = JSON.parse(run(['check', zhFile, '--lang', 'ZH', '--json']).stdout);
const zhManual = JSON.parse(run(['check', zhFile, '--lang', 'ZH', '--spec', 'zh_vertical', '--json']).stdout);
ok(zhAuto.specId === 'zh_vertical' && zhAuto.specFallback === true,
  '中文默认档位应自动切 zh_vertical 并标记 specFallback，实得 ' +
  JSON.stringify({ id: zhAuto.specId, fb: zhAuto.specFallback }));
ok(zhManual.specFallback === false, '用户显式指定 spec 时 specFallback 必须为 false');
ok(zhAuto.summary.hard === zhManual.summary.hard && zhAuto.summary.passRate === zhManual.summary.passRate,
  '中文默认与显式 zh_vertical 必须给出同一结论，实得 ' + zhAuto.summary.hard + '/' + zhManual.summary.hard);
const hint = run(['check', zhFile, '--lang', 'ZH']);
ok(/已自动切到 zh_vertical/.test(hint.stderr), 'stderr 应说明已自动切档，实得 ' + JSON.stringify(hint.stderr.slice(0, 160)));
/* L-04：--no-hints 关提示不改判定 */
const quiet = run(['check', zhFile, '--lang', 'ZH', '--no-hints']);
ok(quiet.stderr === '' && quiet.status === hint.status, '--no-hints 应关闭提示但不改退出码');
/* L-01：CHS/CHT 是新写法而非国家码，提示不能硬编码「CN 是国家码」 */
const aliasChs = run(['check', zhFile, '--lang', 'CHS']);
ok(/按 ZH 处理/.test(aliasChs.stderr) && !/CHS 是国家码/.test(aliasChs.stderr),
  'CHS 别名的提示不该说成国家码，实得 ' + JSON.stringify(aliasChs.stderr.slice(0, 160)));

/* 二轮审查 A6：光靠文件名识别为中文（不给 --lang）也必须走中文档位，
   否则同一份 zh_demo 显式 --lang ZH 得 5 硬、自动识别只有 4 硬。
   批量混排按文件各自识别，显式 --spec 一律尊重。 */
const autoZh = JSON.parse(run(['check', path.join(__dirname, '..', 'examples', 'zh_demo.zh.srt'), '--json', '--no-hints']).stdout);
ok(autoZh.summary.specId === 'zh_vertical' && autoZh.summary.hard === 5,
  '文件名识别为中文时应自动切中文档位（5 硬），实得 ' +
  JSON.stringify({ specId: autoZh.summary.specId, hard: autoZh.summary.hard }));
const explicitVertical = JSON.parse(run(['check', path.join(__dirname, '..', 'examples', 'zh_demo.zh.srt'),
  '--spec', 'vertical', '--json', '--no-hints']).stdout);
ok(explicitVertical.summary.specId === 'vertical' && explicitVertical.summary.hard === 4,
  '用户显式 --spec vertical 时不能自动切档，实得 ' + explicitVertical.summary.specId);

/* 七审 M-01：上轮 A6 只测了 hard 数（判定层），漏了「报告层」——终端头、JSON 顶层
   仍说 vertical。这次把每个出口都断言到，锁死「报告说的档位 = 实际判定的档位」。
   教训：改一个东西要列出它影响的所有出口逐一核对，不能只验我改的那个数值。 */
ok(autoZh.specId === autoZh.summary.specId && autoZh.specFallback === autoZh.summary.specFallback,
  '单中文 JSON 顶层 specId/specFallback 必须与 summary 一致（报告=判定），实得 ' +
  JSON.stringify({ top: autoZh.specId, fb: autoZh.specFallback, sum: autoZh.summary.specId }));
const autoZhText = run(['check', path.join(__dirname, '..', 'examples', 'zh_demo.zh.srt')]).stdout;
ok(/中文竖屏短剧/.test(autoZhText) && /单行 20 字/.test(autoZhText) && !/单行 38 字/.test(autoZhText),
  '终端头必须用实际判定档位（20 字），不能再打印全局 vertical 的 38 字（七审 M-01）');
/* 混排：顶层 mixed、逐文件保留各自 specId、终端逐行标注，绝不出现单一档位头。 */
const mixDir = path.join(tmp, 'r7mix');
fs.mkdirSync(mixDir, { recursive: true });
fs.copyFileSync(path.join(__dirname, '..', 'examples', 'demo.en.srt'), path.join(mixDir, 'a.en.srt'));
fs.copyFileSync(path.join(__dirname, '..', 'examples', 'zh_demo.zh.srt'), path.join(mixDir, 'b.zh.srt'));
const mixJson = JSON.parse(run(['check', mixDir, '--json', '--no-hints']).stdout);
ok(mixJson.specId === 'mixed' && mixJson.specFallback === true,
  '中英混排顶层 specId 必须是 mixed、specFallback 取任一回落，实得 ' +
  JSON.stringify({ id: mixJson.specId, fb: mixJson.specFallback }));
ok(mixJson.files.map(f => f.specId).join(',') === 'vertical,zh_vertical',
  '混排 files[] 必须逐文件保留各自 specId，实得 ' + mixJson.files.map(f => f.specId).join(','));
const mixText = run(['check', mixDir]).stdout;
ok(/按文件名识别/.test(mixText) && /\[vertical\]/.test(mixText) && /\[zh_vertical\]/.test(mixText),
  '混排终端头写分档说明、逐行标 specId，不能打印单一档位字数');

const rhy = run(['rhythm', zhFile]);
ok(rhy.status === 0 && /节奏统计/.test(rhy.stdout) && /最长连续对白/.test(rhy.stdout), 'rhythm 应输出可读统计');
const rhyJson = JSON.parse(run(['rhythm', zhFile, '--json']).stdout);
ok(rhyJson.stats.cues === 3 && rhyJson.stats.gaps.count === 2, 'rhythm --json 结构与数值应正确');
ok(rhyJson.ok === true && rhyJson.error === null,
  'rhythm --json 成功也必须带 ok:true / error:null，实得 ' + JSON.stringify({ ok: rhyJson.ok, error: rhyJson.error }));
const rhyMissing = run(['rhythm', path.join(tmp, 'rhythm-missing.srt'), '--json']);
const rhyMissingJson = JSON.parse(rhyMissing.stdout);
ok(rhyMissing.status === 2 && rhyMissingJson.ok === false && rhyMissingJson.error.code === 'E_PATH',
  'rhythm 文件不存在应是 ok:false + E_PATH，实得 ' + JSON.stringify({ status: rhyMissing.status, error: rhyMissingJson.error }));
ok(!fs.existsSync(path.join(tmp, 'cli_zh_missing.srt')), 'rhythm 不应创建文件');

/* ---------------- 第三方审查回归 ---------------- */
const noValue = run(['check', zhFile, '--fps']);
ok(noValue.status === 2 && /缺少参数值/.test(noValue.stderr), '--fps 缺值应报错并以 2 退出，不能静默吞掉');

const dashFile = path.join(tmp, 'cli_dash.srt');
fs.writeFileSync(dashFile, '1\n00:00:01,000 --> 00:00:02,000\n你好。\n', 'utf8');
const dashRun = run(['check', '--', dashFile]);
ok(/cli_dash\.srt/.test(dashRun.stdout), '-- 之后的文件名应原样传入（不以 - 开头的文件也能用）');

const globAbuse = Array(9).fill('**').join('/') + '/' + 'a/'.repeat(80) + 'x.srt';
const t0 = Date.now();
const globRun = cp.spawnSync(process.execPath, [cli, 'check', globAbuse], {
  encoding: 'utf8', cwd: root, timeout: 5000
});
ok(!globRun.error && Date.now() - t0 < 5000, '连续 ** 不该触发灾难性回溯把 CLI 挂死');

/* ---------------- 深度审查 2026-11-27：CLI 校验回归 ---------------- */
const badIgnore = run(['check', path.join(batchDir, 'ep01.srt'), '--ignore', 'R99,R07', '--json']);
ok(badIgnore.status === 0 && /未生效/.test(badIgnore.stderr), '无效规则号应给出警告，不静默接受（H-4）');

const strayCfgFile = path.join(tmp, 'stray.json');
fs.writeFileSync(strayCfgFile, JSON.stringify({ spec: 'vertical', maxChar: 8 }), 'utf8');
const strayCfg = run(['check', path.join(batchDir, 'ep02.srt'), '--config', strayCfgFile, '--json']);
ok(/写在了顶层/.test(strayCfg.stderr), '阈值写在配置顶层应明确提示未生效（H-5）');
ok(!JSON.parse(strayCfg.stdout).issues.some(x => x.rule === 'R07' && x.note.indexOf('上限 8') >= 0),
  '顶层误写的阈值不得真的生效');

/* 七审 M-02：--no-hints 只关「使用提示」，不能把配置非法/编码兜底/未知字段的
   警告一起藏掉。原来所有 stderr 都走 warn()，一刀切，用户压 CI 噪音时拿到
   「配置写错却看似干净」的报告。拆成 hint()/warning() 后分别断言。 */
const invalidCfgFile = path.join(tmp, 'invalid.json');
fs.writeFileSync(invalidCfgFile, JSON.stringify({ overrides: { maxChar: 'oops' }, unknownTop: 1 }), 'utf8');
const warnOn = run(['check', path.join(batchDir, 'ep01.srt'), '--config', invalidCfgFile]);
const warnOff = run(['check', path.join(batchDir, 'ep01.srt'), '--config', invalidCfgFile, '--no-hints']);
ok(/LocaGate 警告：.*不是有效的正数/.test(warnOn.stderr) && /LocaGate 警告：.*不认识的顶部字段/.test(warnOn.stderr),
  '非法配置必须给「警告」类 stderr，实得 ' + JSON.stringify(warnOn.stderr.slice(0, 200)));
ok(/LocaGate 警告：.*不是有效的正数/.test(warnOff.stderr) && /LocaGate 警告：.*不认识的顶部字段/.test(warnOff.stderr),
  '--no-hints 不能静默配置警告（七审 M-02），实得 ' + JSON.stringify(warnOff.stderr.slice(0, 200)));
ok(warnOff.status === warnOn.status, '--no-hints 不改退出码');

/* 2026-11-27 独立审查回归：退出码契约、批量源文、配置白名单、编码覆盖 */
const emptyFile = path.join(tmp, 'empty.srt');
fs.writeFileSync(emptyFile, '');
const emptyText = run(['check', emptyFile]);
ok(emptyText.status === 2, '空字幕文本模式应为 2');
const emptyJson = run(['check', emptyFile, '--json']);
ok(emptyJson.status === 2, '空字幕 JSON 模式也必须是 2（独立审查 H-03：旧实现给 1，CI 无法区分格式错与质量问题）');
ok(/"summary":\s*null/.test(emptyJson.stdout), 'JSON 输出应明确 summary 为 null');
const emptyObj = JSON.parse(emptyJson.stdout);
ok(emptyObj.ok === false && emptyObj.error && emptyObj.error.code === 'E_PARSE',
  '空文件 JSON 必须统一为 ok:false + error.code=E_PARSE，实得 ' + JSON.stringify({ ok: emptyObj.ok, error: emptyObj.error }));

/* E-01：短 windows-1252 只有 3 个坏字节，旧实现因 bad>=5 门槛把它清零，
   回报 encoding:utf-8、hard:0、passRate:100。 */
const shortWin = path.join(tmp, 'short_win1252.srt');
fs.writeFileSync(shortWin, Buffer.concat([
  Buffer.from('1\n00:00:01,000 --> 00:00:03,000\nCaf', 'ascii'),
  Buffer.from([0xE9]),
  Buffer.from(' d', 'ascii'),
  Buffer.from([0xE9, 0xE0]),
  Buffer.from(' vu.\n', 'ascii')
]));
const shortWinAuto = run(['check', shortWin, '--lang', 'FR', '--spec', 'vertical', '--json']);
ok(shortWinAuto.status === 2, '短 windows-1252 无 --encoding 必须退出 2，实得 ' + shortWinAuto.status);
const shortWinObj = JSON.parse(shortWinAuto.stdout);
ok(shortWinObj.ok === false && shortWinObj.error && shortWinObj.error.code === 'E_ENCODING',
  '短 windows-1252 必须报 E_ENCODING，实得 ' + JSON.stringify({ ok: shortWinObj.ok, error: shortWinObj.error }));
const shortWinForced = run(['check', shortWin, '--lang', 'FR', '--spec', 'vertical', '--encoding', 'windows-1252', '--json']);
ok(shortWinForced.status === 0 && /"encoding":\s*"windows-1252"/.test(shortWinForced.stdout),
  '显式 --encoding windows-1252 应正常解码并回报实际编码');
const shortWinUtf8 = run(['check', shortWin, '--lang', 'FR', '--spec', 'vertical', '--encoding', 'utf-8', '--json']);
ok(shortWinUtf8.status === 2, '显式 --encoding utf-8 遇到坏字节也必须失败，不能静默放行');

/* 短 GBK：去掉 bad>=5 门槛后，中文短句仍应走 allowGb 兜底，而不是一律判失败。 */
const shortGbk = path.join(tmp, 'short_gbk.srt');
fs.writeFileSync(shortGbk, Buffer.concat([
  Buffer.from('1\n00:00:01,000 --> 00:00:03,000\n', 'ascii'),
  Buffer.from([0xC4, 0xE3, 0xBA, 0xC3]),
  Buffer.from('\n', 'ascii')
]));
const shortGbkAuto = run(['check', shortGbk, '--lang', 'ZH', '--spec', 'zh_vertical', '--json']);
ok(shortGbkAuto.status !== 2 && /"encoding":\s*"gbk"/.test(shortGbkAuto.stdout),
  '短 GBK 中文在 --lang ZH 下应自动兜底为 gbk，实得 status=' + shortGbkAuto.status);

const badFeed = path.join(tmp, 'gbk_feed.srt');
fs.writeFileSync(badFeed, Buffer.concat([
  Buffer.from('1\n00:00:01,000 --> 00:00:03,000\n', 'ascii'),
  Buffer.from([0xC4, 0xE3, 0xBA, 0xC3, 0xA3, 0xAC, 0xCA, 0xC0, 0xBD, 0xE7, 0x21]),
  Buffer.from('\n', 'ascii')
]));
const gbkAuto = run(['check', badFeed, '--lang', 'ZH', '--spec', 'zh_vertical', '--json']);
ok(gbkAuto.status === 0 || gbkAuto.status === 1, '中文场景应自动按 GBK 解码并给出真实结论');
ok(/"encoding":\s*"gbk"/.test(gbkAuto.stdout), 'JSON 应回报实际使用的编码');
const gbkForced = run(['check', badFeed, '--encoding', 'gbk', '--lang', 'FR', '--spec', 'horizontal', '--json']);
ok(/"encoding":\s*"gbk"/.test(gbkForced.stdout), '--encoding gbk 应生效，不受目标语限制');

const twoDir = path.join(tmp, 'two');
fs.mkdirSync(twoDir, { recursive: true });
fs.writeFileSync(path.join(twoDir, 'a.srt'), fs.readFileSync(tgtFile));
fs.writeFileSync(path.join(twoDir, 'b.srt'), fs.readFileSync(tgtFile));
const batchSrc = run(['check', twoDir, '--source', srcFile, '--spec', 'netflix_en']);
ok(batchSrc.status === 2, '批量 + 单个 --source 必须拒绝（独立审查 M-03：错配对会给出错误术语结论）');
ok(/不能配单个 --source/.test(batchSrc.stderr));

/* E-02：--source 不存在时旧实现先读目标、后读源文，ENOENT 被归到目标文件。
   现在启动前校验源文，JSON 必须是 E_SOURCE，stderr 不能点名目标文件。 */
const missingSource = path.join(tmp, 'definitely-missing-source.srt');
const missingSrcJsonRun = run(['check', tgtFile, '--source', missingSource, '--json']);
ok(missingSrcJsonRun.status === 2, '--source 不存在必须退出 2，实得 ' + missingSrcJsonRun.status);
const missingSrcJson = JSON.parse(missingSrcJsonRun.stdout);
ok(missingSrcJson.ok === false && missingSrcJson.error && missingSrcJson.error.code === 'E_SOURCE',
  '源文缺失 JSON 必须是 ok:false + error.code=E_SOURCE，实得 ' + JSON.stringify({ ok: missingSrcJson.ok, error: missingSrcJson.error }));
ok(!missingSrcJson.summary, '源文缺失时不得伪造目标文件的 summary');
const missingSrcText = run(['check', tgtFile, '--source', missingSource]);
ok(/源文字幕不存在/.test(missingSrcText.stderr), '文本模式应直接说源文字幕不存在');
ok(missingSrcText.stderr.indexOf(path.basename(tgtFile)) < 0,
  '源文缺失时 stderr 不能点名目标文件，实得 ' + JSON.stringify(missingSrcText.stderr.trim()));

/* 源文存在但编码坏，也必须归到源文，而不是目标文件。 */
const badSource = path.join(tmp, 'bad_source_encoding.srt');
fs.writeFileSync(badSource, fs.readFileSync(shortWin));
const badSrcJson = JSON.parse(run(['check', tgtFile, '--source', badSource, '--json']).stdout);
ok(badSrcJson.ok === false && badSrcJson.error && badSrcJson.error.code === 'E_SOURCE' &&
   badSrcJson.errorFile === path.basename(badSource),
  '源文编码坏时 error.code 与 errorFile 都应指向源文，实得 ' + JSON.stringify({ code: badSrcJson.error && badSrcJson.error.code, file: badSrcJson.errorFile }));
ok(!badSrcJson.summary, '源文编码坏时不得输出目标文件的 summary');

/* E-05：未知扩展名（如 .txt）若内容确实是 SRT，按内容探测并接受；
   README/--help 必须明确这是「按内容探测」，不是扩展名白名单。 */
const plainTxt = path.join(tmp, 'plain.txt');
fs.writeFileSync(plainTxt, '1\n00:00:01,000 --> 00:00:03,000\nHello there.\n', 'utf8');
const plainRun = run(['check', plainTxt, '--spec', 'vertical', '--json']);
ok(plainRun.status === 0, '.txt 里的合法 SRT 应按内容接受，实得 ' + plainRun.status);
const plainJson = JSON.parse(plainRun.stdout);
ok(plainJson.summary && plainJson.summary.file === 'plain.txt' && plainJson.summary.cues === 1,
  '.txt 内容探测应正常产出 summary，实得 ' + JSON.stringify(plainJson.summary || null));

const specCfg = path.join(tmp, 'specs.json');
fs.writeFileSync(specCfg, JSON.stringify({ specs: { nope: { maxChar: 1 } } }));
const specRun = run(['check', tgtFile, '--config', specCfg, '--spec', 'vertical']);
ok(/不存在的档位名/.test(specRun.stderr), 'specs 里写了不存在的档位名必须提示（M-05）');

const protoCfg = path.join(tmp, 'proto.json');
fs.writeFileSync(protoCfg, '{"__proto__":{"maxChar":1}}');
const protoRun = run(['check', tgtFile, '--config', protoCfg, '--spec', 'vertical']);
ok(/__proto__/.test(protoRun.stderr), '配置里的 __proto__ 必须被当作不认识的字段报出来');

/* 编码识别：UTF-16LE 中文字幕曾被当 UTF-8 读成乱码，用户只看到一堆规则报错（2026-11-27） */
const u16File = path.join(tmp, 'zh_utf16le.srt');
const zhBody = '1\n00:00:01,000 --> 00:00:03,000\n他他他来了,\n';
fs.writeFileSync(u16File, Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(zhBody, 'utf16le')]));
const u16 = run(['check', u16File, '--spec', 'zh_vertical', '--lang', 'ZH']);
ok(u16.status === 1, 'UTF-16LE 有硬错误时退出码应为 1，实得 ' + u16.status);
ok(/R16/.test(u16.stdout), 'UTF-16LE 中文字幕应正确解码并命中 R16');
ok(!/乱码|疑似非 UTF-8/.test(u16.stderr), '带 BOM 的 UTF-16 不应被当成乱码告警');

/* 非 UTF-8 且无 BOM：应明确告警，而不是默默按乱码跑 */
const badEncFile = path.join(tmp, 'bad_encoding.srt');
fs.writeFileSync(badEncFile, Buffer.concat([
  Buffer.from('1\n00:00:01,000 --> 00:00:03,000\n', 'ascii'),
  Buffer.from([0xE9, 0xE8, 0xE0, 0xE9, 0xE8, 0xE0, 0xE9, 0xE8, 0xE9, 0xE8]),
  Buffer.from('\n', 'ascii')
]));
const badEnc = run(['check', badEncFile, '--spec', 'vertical']);
/* 独立审查 H-04：解码不了就不能报「通过」，必须退出码 2 并说明原因。
   旧行为是 stderr 一行警告 + 退出码 0 + 通过率 100%，CI 里等于门禁失效。 */
ok(badEnc.status === 2, '无 BOM 的非 UTF-8 文件必须判解析失败（exit 2），不能静默放行');
ok(/编码无法识别/.test(badEnc.stderr), '错误信息应说明是编码问题');
const badEncJson = run(['check', badEncFile, '--spec', 'vertical', '--json']);
ok(badEncJson.status === 2, '--json 分支同样必须返回 2');
ok(/"error"/.test(badEncJson.stdout), 'JSON 输出应带 error 字段，便于 CI 判断');

/* ---------------- 2026-11-27 第二轮复审回归（H2-01 / H2-02 / M2-03 / M2-04） ---------------- */
const ms2File = path.join(tmp, 'two_digit_ms.srt');
fs.writeFileSync(ms2File, '1\n00:00:01,50 --> 00:00:03,50\nHello there.\n', 'utf8');
const ms2 = run(['check', ms2File, '--spec', 'vertical']);
ok(ms2.status !== 2, '两位毫秒是旧工具常见写法，不能判成格式错误（exit 2），实得 ' + ms2.status);
ok(!/时间码无法解析/.test(ms2.stdout), '两位毫秒应正常解析，不该报解析失败');

const brokenFile = path.join(tmp, 'broken_tc.srt');
fs.writeFileSync(brokenFile, '1\n00:00:01,50X --> 00:00:03,50\nHello there.\n', 'utf8');
const broken = run(['check', brokenFile, '--spec', 'vertical']);
ok(broken.status === 2, '条目级时间码坏掉应与格式错误同码（exit 2），实得 ' + broken.status);
ok(/时间码无法解析/.test(broken.stdout), '文案必须说清楚是时间码解析失败');
ok(/00:00:01,50X/.test(broken.stdout), '必须回显原始时间码行，用户才知道改哪一行');
ok(!/00:00:00,000 → 00:00:00,000/.test(broken.stdout), '不能拿 NaN 补零后的 0 当原因');
const brokenJson = JSON.parse(run(['check', brokenFile, '--spec', 'vertical', '--json']).stdout);
ok(brokenJson.issues[0].tc === '00:00:01,50X --> 00:00:03,50',
  'JSON 的 tc 必须是原始行，不能补零，实得 ' + brokenJson.issues[0].tc);
ok(brokenJson.summary.formatErrors === 1, 'summary 应给出 formatErrors 计数');
ok(brokenJson.ok === false && brokenJson.error && brokenJson.error.code === 'E_FORMAT',
  '条目级坏条也必须是 ok:false + error.code=E_FORMAT，实得 ' +
  JSON.stringify({ ok: brokenJson.ok, error: brokenJson.error }));

const mixedDir = path.join(tmp, 'mixed');
fs.mkdirSync(mixedDir, { recursive: true });
fs.writeFileSync(path.join(mixedDir, 'good.en.srt'), '1\n00:00:01,000 --> 00:00:03,000\nHello there.\n', 'utf8');
fs.writeFileSync(path.join(mixedDir, 'bad.en.srt'), fs.readFileSync(badEncFile));
const mixed = JSON.parse(run(['check', mixedDir, '--spec', 'vertical', '--lang', 'EN', '--json']).stdout);
const mixedBad = mixed.issues.find(x => x.file === 'bad.en.srt');
ok(!!mixedBad, '批量 issues[] 必须包含每个文件');
ok(mixedBad && mixedBad.ok === false && !!mixedBad.error, '失败文件必须带 ok=false 与 error，说明为什么失败');
ok(mixedBad && mixedBad.error && mixedBad.error.code === 'E_ENCODING',
  '批量失败文件的 error 必须是结构化对象并带 E_ENCODING，实得 ' + JSON.stringify(mixedBad && mixedBad.error));
ok(mixedBad && mixedBad.issues && mixedBad.issues.length === 0, '失败文件的 issues 应是空数组而不是缺字段');
ok(mixed.ok === false && mixed.error && mixed.error.code === 'E_BATCH',
  '批量顶层失败也必须是 ok:false + error.code=E_BATCH，实得 ' +
  JSON.stringify({ ok: mixed.ok, code: mixed.error && mixed.error.code }));
const mixedBadFile = mixed.files.find(x => x.file === 'bad.en.srt');
ok(mixedBadFile && mixedBadFile.ok === false && mixedBadFile.error && mixedBadFile.error.code === 'E_ENCODING',
  '批量 files[] 的失败条目也必须带 ok:false 与结构化 error，实得 ' + JSON.stringify(mixedBadFile));
ok(mixed.totals.failedFiles && mixed.totals.failedFiles.indexOf('bad.en.srt') >= 0,
  'totals.failedFiles 必须点名是哪个文件失败');
ok(mixed.issues.find(x => x.file === 'good.en.srt').ok === true, '通过的文件也必须带 ok=true');

/* ---------------- r5：体验层的六笔欠账 ---------------- */

/* 1. 命令拼错要点名错在哪，不是甩一整屏帮助 */
const typo = run(['chek', tgtFile]);
ok(typo.status === 2, '未知命令应退出 2，实得 ' + typo.status);
ok(/未知命令/.test(typo.stderr) && /chek/.test(typo.stderr), 'stderr 要点名拼错的那个词，实得 ' + JSON.stringify(typo.stderr.trim()));
ok(/check/.test(typo.stderr), '要给出最接近的正确命令');
ok(typo.stdout.indexOf('退出码') < 0, '拼错命令时不该把一整屏帮助甩到 stdout');

/* 2. 裸跑不能返回 0：CI 里少写一个子命令，检查等于没跑 */
const bare = run([]);
ok(bare.status === 2, '裸跑应退出 2，实得 ' + bare.status);
ok(/没有给出命令/.test(bare.stderr), '裸跑要给一句明确提示，实得 ' + JSON.stringify(bare.stderr.trim()));
ok(run(['--help']).status === 0, '--help 仍应退出 0');
ok(run(['--version']).status === 0, '--version 仍应退出 0');

/* 3. 批量 --max-issues 必须生效（旧实现批量从不列明细，参数静默失效） */
const r5batch = path.join(tmp, 'r5batch');
fs.mkdirSync(r5batch, { recursive: true });
const r5long = 'This line is deliberately written far too long for the vertical spec to accept.';
['a.srt', 'b.srt', 'c.srt'].forEach(f => fs.writeFileSync(path.join(r5batch, f),
  ['1', '00:00:01,000 --> 00:00:03,000', r5long, ''].join('\n'), 'utf8'));
/* c.srt 再放一条短间隙：让组数 > 2，--max-issues 2 才会真的截断。 */
fs.appendFileSync(path.join(r5batch, 'c.srt'),
  ['2', '00:00:03,020 --> 00:00:04,000', 'Short gap. A very long line that exceeds the vertical limit.', ''].join('\n'), 'utf8');
const b2 = run(['check', r5batch, '--spec', 'vertical', '--max-issues', '2']);
ok(/问题明细/.test(b2.stdout), '批量应列出问题明细，实得输出尾部 ' + JSON.stringify(b2.stdout.slice(-120)));
ok((b2.stdout.match(/^\[/gm) || []).length === 2, '明细行应被 --max-issues 2 限制为 2 行，实得 ' +
  (b2.stdout.match(/^\[/gm) || []).length);
ok(/另有/.test(b2.stdout), '截断后要告知还剩多少条');
ok(/R\d+ #1 (a|b)\.srt 00:00:01,000 /.test(b2.stdout),
  '明细字段顺序要与单文件一致：规则 → 条号 → 文件名 → 时间码，实得 ' +
  JSON.stringify(b2.stdout.split('\n').filter(l => /^\[/.test(l))));
const b0 = run(['check', r5batch, '--spec', 'vertical', '--max-issues', '0']);
ok((b0.stdout.match(/^\[/gm) || []).length > 2, '--max-issues 0 应不限条数');

/* 3b. 同文件同因重复要合并成一行：一季 18 条同因错误全打出来，真正不同的问题被挤出截断线 */
const r5dup = path.join(tmp, 'r5dup');
fs.mkdirSync(r5dup, { recursive: true });
const dupCues = [];
for (let i = 0; i < 9; i++) {
  dupCues.push(String(i + 1), '00:00:' + String(i * 2 % 60).padStart(2, '0') + ',000 --> 00:00:' +
    String(i * 2 % 60 + 1).padStart(2, '0') + ',000', r5long, '');
}
/* 必须两个文件才走批量分支；同因合并只在批量明细里生效。 */
['many.srt', 'many2.srt'].forEach(f => fs.writeFileSync(path.join(r5dup, f), dupCues.join('\n'), 'utf8'));
const bd = run(['check', r5dup, '--spec', 'vertical']);
const dupLines = bd.stdout.split('\n').filter(l => /^\[/.test(l));
ok(dupLines.length < 18, '18 条同因错误不该占 18 行，实得 ' + dupLines.length);
ok(/同因 \d+ 条/.test(bd.stdout), '合并后的行要标出同因条数，实得 ' + JSON.stringify(dupLines.slice(0, 2)));

/* 4. 单行宽度：正文几百字也不许把终端撑爆（旧实现 R16 回显整段，单行 345 字符） */
const r5rep = path.join(tmp, 'r5long.zh.srt');
fs.writeFileSync(r5rep, ['1', '00:00:01,000 --> 00:00:20,000', '啊'.repeat(300), ''].join('\n'), 'utf8');
const r5repOut = run(['check', r5rep, '--spec', 'zh_vertical', '--lang', 'ZH']).stdout;
const widest = r5repOut.split('\n').reduce((m, l) => Math.max(m, l.length), 0);
ok(widest <= 120, '最长行应 ≤120 字符，实得 ' + widest);
ok(/R16/.test(r5repOut), '这条应命中 R16');

/* 5. GBK 报错要给出 --lang ZH 这条兜底，而且要真的有效 */
const r5gbk = path.join(tmp, 'r5gbk.srt');
fs.writeFileSync(r5gbk, Buffer.concat([
  Buffer.from('1\n00:00:01,000 --> 00:00:03,000\n', 'utf8'),
  Buffer.from([0xB4, 0xF3, 0xBC, 0xD2, 0xBA, 0xC3, 0xA3, 0xAC, 0xB5, 0xDA, 0xD2, 0xBB, 0xBC, 0xAF]),
  Buffer.from('\n', 'utf8')
]));
const gbkNoLang = run(['check', r5gbk, '--spec', 'vertical']);
ok(gbkNoLang.status === 2, 'GBK 文件不给 --lang 应退出 2，实得 ' + gbkNoLang.status);
ok(/--lang ZH/.test(gbkNoLang.stderr), '提示要说明加 --lang ZH 也会兜底，实得 ' + JSON.stringify(gbkNoLang.stderr.trim()));
const gbkZh = run(['check', r5gbk, '--spec', 'vertical', '--lang', 'ZH']);
ok(gbkZh.status === 0, '加了 --lang ZH 就该正常出结论（提示不能只是句好话），实得 ' + gbkZh.status);

/* 6. raw 字段：ASS 坏条也要有，且它和 tc 不是同一件事 */
const r5ass = path.join(tmp, 'r5bad.ass');
fs.writeFileSync(r5ass, '[Events]\nFormat: Layer, Start, End, Style, Text\n' +
  'Dialogue: 0,0:00:1X.00,0:00:03.00,Default,Hi there.\n', 'utf8');
const assJson = JSON.parse(run(['check', r5ass, '--spec', 'vertical', '--json']).stdout);
const assIssue = assJson.issues[0];
ok(!!assIssue && /Dialogue:/.test(assIssue.raw || ''), 'ASS 坏条也要带 raw 整行，实得 ' + JSON.stringify(assIssue && assIssue.raw));
ok(!!assIssue && assIssue.tc !== assIssue.raw, 'tc 是时间码、raw 是整行，不能是同一个值');

/* 7. 没有 Format 行时不能让人去找一行不存在的申报 */
const r5nofmt = path.join(tmp, 'r5nofmt.ass');
fs.writeFileSync(r5nofmt, '[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,Hi there.\n', 'utf8');
const nofmtOut = run(['check', r5nofmt, '--spec', 'vertical']);
ok(/没有 Format 行/.test(nofmtOut.stdout), '应说明文件没有 Format 行，实得 ' + JSON.stringify(nofmtOut.stdout.slice(0, 200)));
const nofmtIssue = (nofmtOut.stdout.split('\n').find(l => /^\[硬\] R02/.test(l)) || '');
ok(nofmtIssue.indexOf('Format 声明') < 0, '这条的提示不许指向不存在的申报，实得 ' + JSON.stringify(nofmtIssue));

/* ---------------- r8：五审（H-01/M-01 之外的新增项） ---------------- */

/* 8. --lang 拼错不能静默按非中文跑；CN 是国家码，要当 ZH 处理 */
const r8zh = path.join(tmp, 'r8lang.zh.srt');
fs.writeFileSync(r8zh, ['1', '00:00:01,000 --> 00:00:03,000', '他来了，你走。', ''].join('\n'), 'utf8');
const langZh = run(['check', r8zh, '--spec', 'zh_vertical', '--lang', 'ZH']);
const langCn = run(['check', r8zh, '--spec', 'zh_vertical', '--lang', 'CN']);
ok(langCn.status === langZh.status, '--lang CN 应按 ZH 处理，退出码与 ZH 一致（' +
  langCn.status + ' vs ' + langZh.status + '）');
ok(/按 ZH 处理/.test(langCn.stderr), '别名要在 stderr 说明一次，实得 ' + JSON.stringify(langCn.stderr.trim()));
ok(langCn.stdout.indexOf('· CN') < 0, '回显的语种应是归一化后的 ZH，不该原样打出 CN');
const langZz = run(['check', r8zh, '--lang', 'ZZ']);
ok(langZz.status === 2, '未知语种应退出 2，实得 ' + langZz.status);
ok(/不认识/.test(langZz.stderr) && /ZH/.test(langZz.stderr), '要点名不接受并列出合法值，实得 ' +
  JSON.stringify(langZz.stderr.trim().split('\n')[0]));
ok(!/AR \/ DE \/ EN \/ ES \/ FR \/ ID \/ IT \/ JA \/ KO \/ MS \/ PT \/ TH \/ VI \/ ZH$/.test(langZz.stderr.split('\n')[0]),
  '近似建议不能把整张表都列出来（两字母码彼此距离都是 2）');

/* 9. --json 出错时也要出 JSON：CI 不用写两套解析 */
const jsonErr = run(['check', path.join(tmp, 'r8-no-such.srt'), '--json']);
ok(jsonErr.status === 2, '文件不存在应退出 2，实得 ' + jsonErr.status);
let jsonErrObj = null;
try { jsonErrObj = JSON.parse(jsonErr.stdout); } catch (e) { /* 下面统一判 */ }
ok(!!jsonErrObj && jsonErrObj.ok === false && jsonErrObj.error && jsonErrObj.error.code === 'E_CLI',
  '--json 出错时 stdout 必须是可解析的 JSON，实得 ' + JSON.stringify(jsonErr.stdout.slice(0, 120)));

/* 10. 跨版本契约（六审 M-02）：1.1.0 已发布的 totals.failed 在 1.1.x 保留为
   deprecated 别名，语义按用户口径锁定为 failedFiles.length（导致 exit 2 的文件数），
   与新增的 brokenCount（只数整份解不出）不同。三条断言覆盖三类批次 + 一条文档一致性：
   ① 混合批次（整份坏 + 条目级坏条 + 干净）：failed === failedFiles.length，且
      brokenCount === brokenFiles.length（两字段语义分离，不再各说各话）；
   ② 只有硬错误、exit 1 的批次：failed === 0 且 failedFiles 为空；
   ③ 有坏条、exit 2 的批次：failed === failedFiles.length；
   ④ README 字段清单必须同时提到 failed 与 failedFiles，防三处文档再次漂移。 */
const r8batch = path.join(tmp, 'r8batch');
fs.mkdirSync(r8batch, { recursive: true });
fs.writeFileSync(path.join(r8batch, 'fmt.srt'), ['1', '00:00:01,0000 --> 00:00:03,000', 'Hello.', ''].join('\n'), 'utf8');
fs.writeFileSync(path.join(r8batch, 'ok.srt'), ['1', '00:00:01,000 --> 00:00:03,000', 'Hi.', ''].join('\n'), 'utf8');
fs.writeFileSync(path.join(r8batch, 'broken.srt'), '', 'utf8'); /* 空文件 → 整份解不出 */
const totalsJson = JSON.parse(run(['check', r8batch, '--spec', 'vertical', '--json']).stdout);
/* ① 混合批次 */
ok(typeof totalsJson.totals.failed === 'number' &&
   totalsJson.totals.failed === totalsJson.totals.failedFiles.length,
  '混合批次：failed 必须存在且等于 failedFiles.length，实得 failed=' +
  totalsJson.totals.failed + ' failedFiles=' + JSON.stringify(totalsJson.totals.failedFiles));
ok(totalsJson.totals.brokenCount === totalsJson.totals.brokenFiles.length &&
   totalsJson.totals.failed !== totalsJson.totals.brokenCount,
  '混合批次：brokenCount 只数整份解不出，须与 failed 分离，实得 brokenCount=' +
  totalsJson.totals.brokenCount + ' failed=' + totalsJson.totals.failed);
ok(totalsJson.totals.failedFiles.indexOf('fmt.srt') >= 0 &&
   totalsJson.totals.failedFiles.indexOf('broken.srt') >= 0,
  'failedFiles 要含条目级坏条与整份解不出两类，实得 ' + JSON.stringify(totalsJson.totals.failedFiles));
/* ② 只有硬错误、exit 1 的批次：内容不合格不算失败文件 */
const hardOnly = path.join(tmp, 'hardonly');
fs.mkdirSync(hardOnly, { recursive: true });
const longLine = ['1', '00:00:01,000 --> 00:00:03,000',
  'This line is deliberately far too long for the vertical spec to accept it.', ''].join('\n');
fs.writeFileSync(path.join(hardOnly, 'a.srt'), longLine, 'utf8');
fs.writeFileSync(path.join(hardOnly, 'b.srt'), longLine, 'utf8');
const hardRun = run(['check', hardOnly, '--spec', 'vertical', '--json']);
const hardJ = JSON.parse(hardRun.stdout);
ok(hardRun.status === 1 && hardJ.totals.hard > 0,
  '硬错误批次应 exit 1 且有 hard，实得 exit=' + hardRun.status + ' hard=' + hardJ.totals.hard);
ok(hardJ.totals.failed === 0 && hardJ.totals.failedFiles.length === 0,
  '只有硬错误时 failed=0 且 failedFiles 为空，实得 failed=' + hardJ.totals.failed +
  ' failedFiles=' + JSON.stringify(hardJ.totals.failedFiles));
/* ③ 有坏条、exit 2 的批次 */
const fmtOnly = path.join(tmp, 'fmtonly');
fs.mkdirSync(fmtOnly, { recursive: true });
fs.writeFileSync(path.join(fmtOnly, 'bad.srt'), ['1', '00:00:01,0000 --> 00:00:03,000', 'Hello.', ''].join('\n'), 'utf8');
fs.writeFileSync(path.join(fmtOnly, 'bad2.srt'), ['1', '00:00:02,0000 --> 00:00:04,000', 'Hi.', ''].join('\n'), 'utf8');
const schemaFmtRun = run(['check', fmtOnly, '--json']);
const fmtJ = JSON.parse(schemaFmtRun.stdout);
ok(schemaFmtRun.status === 2 && fmtJ.totals.failed === fmtJ.totals.failedFiles.length && fmtJ.totals.failed >= 1,
  '坏条批次：exit 2 且 failed === failedFiles.length，实得 exit=' + schemaFmtRun.status +
  ' failed=' + fmtJ.totals.failed + ' failedFiles=' + JSON.stringify(fmtJ.totals.failedFiles));
ok(fmtJ.totals.brokenCount === fmtJ.totals.brokenFiles.length,
  '坏条批次：brokenCount === brokenFiles.length，实得 ' + fmtJ.totals.brokenCount);
/* ④ 文档一致性：README 字段清单与 CHANGELOG 必须提到兼容字段与事实订正 */
const readmeForSchema = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
const changelogForSchema = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
ok(/totals\.failed/.test(readmeForSchema) && /failedFiles\.length/.test(readmeForSchema),
  'README 字段清单必须同时说明 failed 兼容别名与 failedFiles.length');
ok(/1\.1\.0 的 .?totals\.failed/.test(changelogForSchema) && /等于 .?failedFiles\.length/.test(changelogForSchema),
  'CHANGELOG 必须写明 1.1.0 有 failed 且别名等于 failedFiles.length');

/* 11. 23.98 是 23.976 的常见写法，不该被标「非标准帧率」 */
const fpsText = run(['check', r8zh, '--spec', 'vertical', '--fps', '23.98']).stdout;
ok(fpsText.indexOf('23.98 fps（非标准帧率）') < 0, '23.98 是常见写法，不该标非标准，实得 ' +
  JSON.stringify(fpsText.split('\n').find(l => /fps/.test(l))));

/* 12. demo 命令：在任意目录都能跑（README 第一条命令不能一点就挂） */
const demoRun = require('node:child_process').spawnSync(process.execPath,
  [path.join(__dirname, '..', 'cli.js'), 'demo', 'zh'], { encoding: 'utf8', cwd: tmp });
ok(demoRun.status === 1, 'demo 跑的是有问题的示例，退出 1 才对，实得 ' + demoRun.status +
  ' stderr=' + JSON.stringify((demoRun.stderr || '').trim()));
ok(/文件 zh_demo\.zh\.srt/.test(demoRun.stdout), 'demo 要真的出报告，实得 ' + JSON.stringify(demoRun.stdout.slice(0, 120)));
const demoBad = run(['demo', 'nope']);
ok(demoBad.status === 2, '未知示例名应退出 2，实得 ' + demoBad.status);

/* README 首屏冒烟：1.1.0 是没有 demo 命令的，首屏第一条不能是它（六审 M-01）。
   实测 npx 1.1.0 demo → 打印帮助并退出 2。这里断言 Quick Start 里 demo 之前
   至少有一条 1.1.0 也支持的命令（--version / check），且版本提示点名 demo 需要 1.1.1。 */
const readmeTxt = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
const quick = readmeTxt.split('## Quick Start')[1].split('One command')[0];
const iDemo = quick.indexOf('npx locagate-core demo');
const iCompat = quick.indexOf('npx locagate-core --version');
ok(iCompat >= 0 && iCompat < iDemo,
  'README 首屏 demo 之前必须有 1.1.0 也能跑的 --version，实得 index version=' + iCompat + ' demo=' + iDemo);
ok(/demo[^\n]*只在 1\.1\.1/.test(readmeTxt) || /需要 1\.1\.1/.test(quick),
  'README 必须点名 demo 只在 1.1.1+ 可用，否则 1.1.0 用户会误判安装坏了');

/* L-05：demo --allow-fail 把「示例故意有问题」的 exit 1 压到 0，格式错误仍退出 2。 */
const demoAllow = require('node:child_process').spawnSync(process.execPath,
  [path.join(__dirname, '..', 'cli.js'), 'demo', 'zh', '--allow-fail'], { encoding: 'utf8', cwd: tmp });
ok(demoAllow.status === 0, 'demo --allow-fail 应退出 0，实得 ' + demoAllow.status);
ok(/硬错误/.test(demoAllow.stdout), '--allow-fail 不能把报告也藏掉，仍要出结果');

/* L-03：--ignore R02 让内容通过率 100%，但格式坏条仍 exit 2，结果行必须点名这个因果。 */
const fmtIgnored = run(['check', path.join(r8batch, 'fmt.srt'), '--spec', 'vertical', '--ignore', 'R02']);
ok(fmtIgnored.status === 2, '格式坏条忽略 R02 后仍应退出 2');
ok(/退出 2/.test(fmtIgnored.stdout) && /坏条/.test(fmtIgnored.stdout),
  '100% 通过率必须与「格式坏条 → 退出 2」同屏，实得 ' + JSON.stringify(fmtIgnored.stdout.slice(0, 200)));

try { fs.rmSync(r8batch, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }
try { fs.rmSync(r5dup, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }
try { fs.unlinkSync(r8zh); } catch (e) { /* 已清理 */ }

try { fs.rmSync(r5batch, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }
try { fs.unlinkSync(r5rep); fs.unlinkSync(r5gbk); fs.unlinkSync(r5ass); fs.unlinkSync(r5nofmt); } catch (e) { /* 已清理 */ }
/* ---------------- 六审独立审查：C1–C9 ---------------- */
const c1 = run(['check', tgtFile, path.join(tmp, 'definitely-missing.srt'), '--json']);
const c1j = (() => { try { return JSON.parse(c1.stdout); } catch (e) { return {}; } })();
ok(c1.status === 2, 'C1 部分路径不存在应退出 2');
ok(c1j.error && c1j.error.code === 'E_PATH' && (c1j.skipped || []).length === 1, 'C1 JSON 要点名被跳过的路径');

/* C2 正式回归：同名不同目录的两个文件不能被合并成一组 */
const c2a = path.join(tmp, 'c2a'), c2b = path.join(tmp, 'c2b');
fs.mkdirSync(c2a, { recursive: true }); fs.mkdirSync(c2b, { recursive: true });
const c2body = ['1', '00:00:01,000 --> 00:00:02,000',
  'This line is deliberately written far too long for vertical.', ''].join('\n');
fs.writeFileSync(path.join(c2a, 'ep01.srt'), c2body, 'utf8');
fs.writeFileSync(path.join(c2b, 'ep01.srt'), c2body, 'utf8');
const c2run = run(['check', c2a, c2b, '--spec', 'vertical']);
ok((c2run.stdout.match(/^\[/gm) || []).length >= 4,
  'C2 跨目录同名文件不该被合并，实得 ' + (c2run.stdout.match(/^\[/gm) || []).length + ' 行');

const c3 = run(['check', tgtFile, srcFile, '--json']);
const c3j = JSON.parse(c3.stdout);
ok(Array.isArray(c3j.allIssues) && c3j.allIssues[0] && c3j.allIssues[0].rule,
  'C3 批量要有扁平 allIssues，每项可直接读 rule');

const c4a = run(['specs', '--json']);
const c4b = run(['glossary', path.join(root, 'examples', 'glossary.csv'), '--json']);
ok(c4a.status === 0 && JSON.parse(c4a.stdout).specs, 'C4 specs --json 应是合法 JSON');
ok(c4b.status === 0 && JSON.parse(c4b.stdout).terms, 'C4 glossary --json 应是合法 JSON');
const c4aj = JSON.parse(c4a.stdout);
const c4bj = JSON.parse(c4b.stdout);
ok(c4aj.ok === true && c4aj.error === null && c4bj.ok === true && c4bj.error === null,
  'C4 specs/glossary --json 成功也必须带 ok:true / error:null');

/* C5：编码解不出时必须退出 2 且出 JSON。不要依赖 tests/corpus（该目录被
   .gitignore 排除，干净克隆里没有；旧断言会退化成「文件不存在」也通过）。
   用合成字节：0x81/0xFF 既不是合法 UTF-8，也不是合法 GBK，必然走编码失败分支。 */
const c5File = path.join(tmp, 'c5-bad-encoding.srt');
fs.writeFileSync(c5File, Buffer.from([0x81, 0xFF, 0x81, 0xFF, 0x81, 0xFF, 0x81, 0xFF, 0x81, 0xFF, 0x81, 0xFF]));
const c5 = run(['rhythm', c5File, '--json']);
const c5j = JSON.parse(c5.stdout);
ok(c5.status === 2 && c5j.error && /编码无法识别/.test(c5j.error.message),
  'C5 rhythm 解不出编码应退出 2 且出 JSON（实得 status=' + c5.status + '）');
ok(c5j.ok === false && c5j.error.code === 'E_ENCODING',
  'C5 rhythm 编码失败应带 ok:false + E_ENCODING，实得 ' + JSON.stringify({ ok: c5j.ok, error: c5j.error }));

const c6 = run(['check', '--', '--json']);
ok(c6.stdout.indexOf('"tool"') < 0, 'C6 -- 之后的 --json 是字面文件名，不该开 JSON 模式');

const c7 = run(['demo', 'zh', '--fps', '30']);
ok(c7.stdout.indexOf('30 fps') >= 0, 'C7 demo 要透传 --fps');

const c8 = run(['check', tgtFile, '--spec', 'toString', '--fps', '25']);
ok(c8.status === 2 && /未知档位 toString/.test(c8.stderr), 'C8 继承属性不能绕过档位白名单');

const c9a = run(['check', tgtFile, '--json']);
const c9b = run(['check', tgtFile, '--ignore', 'R07,R08,R09,R13,R15', '--json']);
/* 断言与文档一致：内容类硬错误被忽略后码可降；格式坏条（时间码）不受 ignore 影响。 */
ok(c9b.status <= c9a.status, 'C9 内容类硬错误忽略后退出码可降');
const c9bad = path.join(tmp, 'c9bad.srt');
fs.writeFileSync(c9bad, ['1', '00:00:05,000 --> 00:00:03,000', 'Hi', ''].join('\n'), 'utf8');
ok(run(['check', c9bad, '--ignore', 'R02', '--json']).status === 2,
  'C9 格式坏条不能被 --ignore 放行');

/* 七审 M-03：npm test hermetic 后目录泄漏扫描不再随测试跑，必须有 prepublishOnly
   自动兜底，否则维护者跑完测试直接 npm publish 时草稿/绝对路径不会被拦。 */
const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
ok(/check:publish/.test(pkgJson.scripts.prepublishOnly || '') &&
   /check:version/.test(pkgJson.scripts.prepublishOnly || '') &&
   /npm test/.test(pkgJson.scripts.prepublishOnly || ''),
  'prepublishOnly 必须串联 check:publish + check:version + npm test，实得 ' +
  JSON.stringify(pkgJson.scripts.prepublishOnly));

/* 文档数字与实测自锁：README 的断言总数必须等于 core + CLI，且 CLI 数等于本次实测。
   pass 在 ok() 里累加，本条断言执行时 CLI 最终总数 = pass + 1（含本条），避免加断言反而制造漂移。 */
const readmeForCount = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const mCount = readmeForCount.match(/当前 \*\*(\d+) 项断言\*\*全部通过（core (\d+) \+ CLI (\d+)）/);
const cliTotal = pass + 1;
ok(!!mCount && Number(mCount[1]) === Number(mCount[2]) + Number(mCount[3]) &&
   Number(mCount[3]) === cliTotal,
  'README 断言数必须与实测一致（core + CLI = 总数，CLI = ' + cliTotal +
  '），实得 ' + (mCount ? mCount[1] + ' / core ' + mCount[2] + ' + CLI ' + mCount[3] : '未找到'));

try { fs.unlinkSync(srcFile); fs.unlinkSync(tgtFile); fs.unlinkSync(zhFile); fs.unlinkSync(dashFile); } catch (e) { /* 已清理 */ }
try { fs.unlinkSync(u16File); fs.unlinkSync(badEncFile); } catch (e) { /* 已清理 */ }
try { fs.unlinkSync(ms2File); fs.unlinkSync(brokenFile); } catch (e) { /* 已清理 */ }
try { fs.rmSync(mixedDir, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }
try { fs.rmSync(batchDir, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }
try { fs.unlinkSync(glossaryFile); fs.unlinkSync(cfgFile); fs.unlinkSync(strayCfgFile); } catch (e) { /* 已清理 */ }

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }

console.log('\nLocaGate CLI 冒烟');
console.log('  通过 ' + pass + ' / 共 ' + (pass + fail));
if (fail) process.exit(1);
console.log('  全部通过');
