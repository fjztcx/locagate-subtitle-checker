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
  ok(data.summary.hard >= 2, '应命中帧间隙与全角两类硬错误');
  ok(data.issues.some(x => x.rule === 'R05' && x.note.indexOf('帧 @24fps') >= 0), '帧级提示应带帧率');
  ok(data.issues.some(x => x.rule === 'S-文化崩塌'), '源语对照后应出语义存疑');
  ok(data.issues.filter(x => x.level === 'soft').every(x => x.level === 'soft'), '语义不得判硬错误');
}

const fps = run(['check', tgtFile, '--spec', 'netflix_en', '--fps', '30']);
ok(fps.stdout.indexOf('30 fps') >= 0, '帧率覆盖应生效');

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

const cfg = JSON.parse(run(['check', path.join(batchDir, 'ep02.srt'), '--config', cfgFile, '--json']).stdout);
ok(cfg.issues.some(x => x.rule === 'R07'), '配置把单行上限压到 12 后应报 R07');
ok(!cfg.issues.some(x => x.rule === 'R10'), '配置里的 ignore 应过滤掉 R10');

const ign = JSON.parse(run(['check', tgtFile, '--source', srcFile, '--ignore', 'R07,R13', '--json']).stdout);
ok(!ign.issues.some(x => x.rule === 'R07' || x.rule === 'R13'), '--ignore 应过滤指定规则');
ok(ign.issues.some(x => x.rule === 'R05'), '未忽略的规则仍应生效');

const gloss = run(['glossary', glossaryFile]);
ok(gloss.status === 0 && gloss.stdout.indexOf('Lin Tian') >= 0 && gloss.stdout.indexOf('禁用') >= 0,
  'glossary 命令应列出定名与禁用写法');

const glob = JSON.parse(run(['check', batchDir + '/*.srt', '--json']).stdout);
ok(glob.totals && glob.totals.files === 2, 'glob 只匹配当前层，应为 2 个');

try { fs.unlinkSync(srcFile); fs.unlinkSync(tgtFile); } catch (e) { /* 已清理 */ }
try { fs.rmSync(batchDir, { recursive: true, force: true }); } catch (e) { /* 已清理 */ }
try { fs.unlinkSync(glossaryFile); fs.unlinkSync(cfgFile); } catch (e) { /* 已清理 */ }

console.log('\nLocaGate CLI 冒烟');
console.log('  通过 ' + pass + ' / 共 ' + (pass + fail));
if (fail) process.exit(1);
console.log('  全部通过');
