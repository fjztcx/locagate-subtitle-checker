#!/usr/bin/env node
/**
 * 发布前自检：确认「将进 npm 包 / 将进仓库」的文件里没有不该公开的东西。
 *
 * 背景（2026-11-27 独立审查 B-01 / L-04）：
 * 这份工具的发布源与商业版共用同一个上级目录，而「上传哪些文件」是由 git 与
 * npm 的 files 白名单决定的，不是由「我想传哪个目录」决定的。任何人误在上级目录
 * 执行 git add -A，server/ 里的默认口令与 SQLite 实库就会一起进公开仓库且无法撤回。
 * 这个脚本把「不该进包的东西」做成可执行断言，本地与 CI 都跑。
 *
 * 退出码：0 = 可发布；1 = 命中禁止项，不许发。
 *
 * hermetic 约定（六审 M-04）：`--self-test` 只验证「判据本身有效」，不扫真实目录。
 * 目录里留一张带本机路径的草稿，应该由 `npm run check:publish` 报出来，而不是让
 * `npm test`（它调用 --self-test）变红——把发布卫生问题和单元测试混在一起，
 * 既拖垮贡献者体验，又让错误指向「自测 0 项」而不是具体文件。
 */
'use strict';

const selfTest = process.argv.indexOf('--self-test') >= 0;

const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const FORBIDDEN = [
  { re: /(^|\/)server\//i, why: '商业版服务端（含默认口令与数据模型）' },
  { re: /(^|\/)_tmp\//i, why: '临时素材（可能含受版权保护的字幕）' },
  { re: /(^|\/)_build\//i, why: '本机推送脚本（含绝对路径与分支操作）' },
  { re: /(^|\/)coverage\//i, why: '覆盖率产物（含本机绝对路径）' },
  { re: /(^|\/)node_modules\//i, why: '依赖目录' },
  { re: /\.(db|sqlite|sqlite3)$/i, why: '本地数据库实库' },
  { re: /\.zip$/i, why: '旧快照压缩包' },
  { re: /(^|\/)(深度审查报告|工具辅助审查报告|测试严谨性评估|商业版判断与定价|Release_[^/]*材料包)/, why: '内部文档' },
  /* 关键词兜底而不是逐个列文件名：审查轮次每来一轮就多几个名字（闭环 / 复审 / 三审复盘 /
     问题清单_r5），枚举永远追不上。`.workbuddy/` 是本机 agent 的记忆目录，里面是
     「当前状态 + 待办 + 本机路径」，比复盘文档更不该进公开仓库（五审 M-03）。 */
  { re: /(^|\/)[^/]*(闭环|审查|复审|复盘|问题清单|评审|评估|定价|材料包)/, why: '内部审查/复盘文档（含逐条缺陷与外部系统状态）' },
  { re: /(^|\/)\.workbuddy(\/|$)/, why: '本机 agent 记忆目录' }
];

const problems = [];
const notes = [];

function fail(msg) { problems.push(msg); }

/* 1. 包内容白名单实测 */
let packed = null;
try {
  const out = cp.execSync('npm pack --dry-run --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const json = JSON.parse(out.slice(out.indexOf('[')));
  packed = json[0].files.map(f => f.path);
} catch (e) {
  fail('无法获取 npm 包文件清单（npm pack --dry-run --json 失败）：' + e.message);
}

if (packed) {
  /* --self-test 不看真实包清单：只验判据，不验当前目录（M-04）。 */
  if (!selfTest) {
    packed.forEach(p => {
      FORBIDDEN.forEach(f => {
        if (f.re.test(p)) fail('包里出现禁止项「' + p + '」：' + f.why);
      });
    });
  }
  notes.push('包内文件 ' + packed.length + ' 个');
}

/* 2. 仓库里会进版本控制的文件（只看本目录，不递归上级） */
function walk(dir, acc, depth) {
  if (depth > 4) return acc;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(d => {
    if (d.name === '.' || d.name === '..' || d.name === 'node_modules' || d.name === '.git') return;
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, acc, depth + 1);
    else acc.push(path.relative(process.cwd(), p).replace(/\\/g, '/'));
  });
  return acc;
}
let repoFiles = [];
try { repoFiles = walk(process.cwd(), [], 0); } catch (e) { notes.push('仓库自检跳过：' + e.message); }
if (!selfTest) {
  repoFiles.forEach(p => {
    FORBIDDEN.forEach(f => {
      if (f.re.test(p)) fail('仓库里出现禁止项「' + p + '」：' + f.why);
    });
  });
}
notes.push('目录内文件 ' + repoFiles.length + ' 个');

/* 3. 包内 / 仓库内文本不得含本机绝对路径
   旧判据把某个固定目录名写进了正则，只保护那一个路径：换个用户名下的自建目录就整层
   失效，脚本照样打印「通过」——这层隐私保护曾是假保证（复审 2026-11-27 M-02 实测）。
   改为通用判据：
     - Windows 盘符路径：单字母 + 冒号 + 斜杠（正/反都可），且前面不能是字母数字
       （否则 https:// 里的那个冒号会被误命中）
     - POSIX 个人目录：/Users/<name>/ 或 /home/<name>/
   系统级路径（/usr/local/bin）不算隐私，不拦。 */
const LOCAL_PATH_RE = /(^|[^A-Za-z0-9])((?:[A-Za-z]:[\\/]|\/(?:Users|home)\/)[^\s'"`<>|]{1,120})/;

function findLocalPath(txt) {
  const m = LOCAL_PATH_RE.exec(String(txt == null ? '' : txt));
  return m ? m[2] : '';
}

function scanLocalPaths(list, label) {
  list.forEach(p => {
    if (!/\.(js|json|md|html|srt|vtt|ass|ssa|csv|yml|yaml|txt)$/i.test(p)) return;
    let txt = '';
    try { txt = fs.readFileSync(p, 'utf8'); } catch (e) { return; }
    const hit = findLocalPath(txt);
    /* CI 日志里反斜杠容易被二次转义，统一按 / 显示，路径仍然可辨认。 */
    if (hit) fail(label + '「' + p + '」含本机绝对路径：' + hit.replace(/\\/g, '/'));
  });
}

if (packed && !selfTest) scanLocalPaths(packed, '包里');
/* 目录里但不在包内的文件同样会公开：真实发布目录没有 .git，「公开集合」就是目录内文件
   （README、CHANGELOG 之外的 notes、草稿、临时说明都会随 git 走）。
   旧实现只扫包清单，于是把一条本机绝对路径写进 notes-extra.md 也照样打印「通过」——
   判据是对的，漏的是扫描集合（四审 H-01）。
   M-04：这段真实目录扫描只在正式 check:publish 跑；--self-test 用下面的探针验证
   扫描函数本身有效即可，不把草稿算成「单元自测失败」。 */
if (!selfTest) scanLocalPaths(repoFiles.filter(p => !packed || packed.indexOf(p) < 0), '目录内');

/* 4. 版本号三处一致：package.json / index.html data 属性 / 页脚展示 */
try {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const html = fs.readFileSync('index.html', 'utf8');
  const attr = (html.match(/data-locagate-version="([^"]+)"/) || [])[1];
  if (attr !== pkg.version) fail('index.html 的 data-locagate-version=' + attr + '，与 package.json ' + pkg.version + ' 不一致');
  if (html.indexOf('v' + pkg.version) < 0) fail('index.html 页脚未展示当前版本 v' + pkg.version);
} catch (e) {
  fail('版本一致性检查失败：' + e.message);
}

/* 5. 明确禁止把上级目录整体纳入版本控制 */
if (fs.existsSync(path.join(process.cwd(), '..', '.git')) && !fs.existsSync(path.join(process.cwd(), '.git'))) {
  fail('上级目录存在 .git 而本目录没有：发布源必须独立初始化仓库，避免上级的商业版资产被一起带走');
}

/* 6. 与 git 实际入库集合交叉校验。
   目录里有 45 个文件，仓库里可能只有 38 个——被 ignore 的不进仓库，没 add 的也不进。
   真正公开的是 git 跟踪的那一份，所以禁止项必须再按 tracked 集合查一次，
   两个数字也要如实报出来（复审 2026-11-27 L2-06）。 */
let tracked = null;
if (!fs.existsSync(path.join(process.cwd(), '.git'))) {
  notes.push('git 已跟踪集合跳过：本目录未初始化仓库（发布源经 API 推送，本机没有 .git）');
} else {
  try {
    tracked = cp.execSync('git ls-files', { encoding: 'utf8', cwd: process.cwd(), stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n').map(s => s.trim()).filter(Boolean);
  } catch (e) {
    fail('git ls-files 执行失败，无法核对真正入库的文件集合：' + e.message.split('\n')[0]);
  }
}
if (tracked) {
  notes.push('git 已跟踪 ' + tracked.length + ' 个文件');
  if (!selfTest) {
    tracked.forEach(p => {
      FORBIDDEN.forEach(f => {
        if (f.re.test(p)) fail('git 已跟踪禁止项「' + p + '」：' + f.why);
      });
    });
    /* 已跟踪但不在 npm 包里的文件（CI 配置、测试）同样会公开，路径检测要一起过。 */
    scanLocalPaths(tracked.filter(p => !packed || packed.indexOf(p) < 0), 'git 已跟踪');
    const untracked = repoFiles.filter(p => tracked.indexOf(p) < 0);
    if (untracked.length) notes.push('未入库 ' + untracked.length + ' 个（不入包、不会公开）');
  }
}

/* 7. 自测：路径检测本身必须能被证明有效。
   「注入一个本机路径仍然通过」这种事只靠人肉试是防不住的，
   所以把正反例做成断言：--self-test 时任何一条不符合预期就退出 1。
   样本按片段拼装：源码里不出现完整的盘符路径字面量，否则通用自审会把测试夹具
   本身当成「硬编码绝对路径」报警，把真问题和夹具混在一起。 */
if (process.argv.indexOf('--self-test') >= 0) {
  const WIN = (...seg) => seg.join('\\');
  const POSIX = (...seg) => '/' + seg.join('/');
  const mustHit = [
    WIN('C:', 'Users', 'HUAWEI', 'Doubao', '笔记.md'),
    WIN('E:', 'data', 'out.srt'),
    WIN('C:', 'temp', 'a.txt'),
    '见 https://example.com 与 ' + WIN('C:', 'temp', 'a.txt'),
    POSIX('Users', 'alice', 'project', 'README.md'),
    POSIX('home', 'bob', '.bashrc'),
    'D:' + '/WORKBUDDY/LocaGate/opensource/README.md',
    'path=`D:' + '/WORKBUDDY/x`'
  ];
  const mustMiss = [
    'https://example.com/a/b',
    'http://localhost:8080/api',
    'src/core/index.js',
    '/usr/local/bin/locagate',
    'npm i -g locagate-core',
    'const fmt = line.match(/^\\s*Format:\\s*(.*)$/i);',
    'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hi.',
    '见 docs/RULES.md 与 tests/corpus/utf-8.srt'
  ];
  const bad = [];
  mustHit.forEach(s => { if (!findLocalPath(s)) bad.push('该拦没拦：' + s); });
  mustMiss.forEach(s => { const h = findLocalPath(s); if (h) bad.push('误拦：' + s + ' → ' + h); });

  /* 文件名黑名单也要有正反例：只测路径正则的话，「新增一类复盘文档名字却忘了加规则」
     照样全绿——五审 M-03 正是这个形状（复审记录.md / 三审复盘.md 两边都不拦）。 */
  const forbiddenHit = ['五审闭环_2026-11-27.md', '复审记录.md', '三审复盘.md',
    '问题清单_r5.md', '.workbuddy/state.json', 'docs/审查标准.md',
    'docs/_tmp/ep01.srt', 'examples/server/config.json',
    '测试严谨性评估.md', '商业版判断与定价.md', 'Release_1.1.1_材料包.md'];
  const forbiddenMiss = ['README.md', 'docs/RULES.md', 'tests/core.test.js', 'CHANGELOG.md',
    'examples/demo.en.srt'];
  forbiddenHit.forEach(p => {
    if (!FORBIDDEN.some(f => f.re.test(p))) bad.push('该拦没拦（文件名）：' + p);
  });
  forbiddenMiss.forEach(p => {
    const f = FORBIDDEN.filter(x => x.re.test(p));
    if (f.length) bad.push('误拦（文件名）：' + p + ' ← ' + f[0].why);
  });

  /* 扫描集合自测：光正则对不够——H-01 就是「判据能命中、文件根本没进扫描列表」。
     真的写一个含本机路径的探针文件，交给 scanLocalPaths 看它会不会被扫到，再删掉。
     M-04：只把探针这一个文件交给扫描函数，不 walk 整个目录——否则目录里本来就有
     的草稿会把「没扫到探针」也凑成命中，自测结果随目录内容漂移，不 hermetic。 */
  const probe = path.join(process.cwd(), '.scan-probe.md');
  const probeRel = path.relative(process.cwd(), probe).replace(/\\/g, '/');
  const before = problems.length;
  try {
    fs.writeFileSync(probe, '泄漏：' + WIN('C:', 'Users', 'tester', 'x.md') + '\n');
    scanLocalPaths([probeRel], '探针');
    if (problems.length === before) bad.push('探针文件含本机路径却没被 scanLocalPaths 扫到（扫描函数失效）');
  } finally {
    try { fs.unlinkSync(probe); } catch (e) { /* 删不掉也不该让自测崩 */ }
    problems.length = before;
  }
  /* 只判合成样本：真实目录扫描已按 M-04 拆到正式 check:publish。
     以前这里额外判 problems（真实目录），导致贡献者留一张草稿就把 npm test 弄红，
     错误还呈现成「自测 0 项 / 实际命中 1 项」，误导成测试夹具坏了。 */
  if (bad.length) {
    console.error('路径检测自测未通过（自测 ' + bad.length + ' 项）：');
    bad.forEach(b => console.error('  ✘ ' + b));
    process.exit(1);
  }
  console.log('路径检测自测通过：' + mustHit.length + ' 个正例全部命中、' + mustMiss.length + ' 个反例全部放行；' +
    '文件名黑名单 ' + forbiddenHit.length + ' 个正例命中、' + forbiddenMiss.length + ' 个反例放行' +
    '（真实目录扫描由 check:publish 负责）');
  process.exit(0);
}

if (problems.length) {
  console.error('发布前自检未通过（' + problems.length + ' 项）：');
  problems.forEach(p => console.error('  ✘ ' + p));
  console.error('\n修完再发。不要 --no-verify 绕过。');
  process.exit(1);
}
console.log('发布前自检通过：' + notes.join(' · '));
