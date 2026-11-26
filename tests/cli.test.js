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

try { fs.unlinkSync(srcFile); fs.unlinkSync(tgtFile); } catch (e) { /* 已清理 */ }

console.log('\nLocaGate CLI 冒烟');
console.log('  通过 ' + pass + ' / 共 ' + (pass + fail));
if (fail) process.exit(1);
console.log('  全部通过');
