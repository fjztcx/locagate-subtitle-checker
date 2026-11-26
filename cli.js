#!/usr/bin/env node
/*!
 * LocaGate CLI —— 与浏览器/演示页共用 core/index.js，零运行时依赖。
 * 用法：
 *   locagate check <文件|目录|glob> [选项]
 *   locagate specs
 *   locagate glossary <术语表>      校验并预览词表
 *   locagate --version | --help
 * 退出码：0 无硬错误 / 1 有硬错误 / 2 参数或文件错误
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const C = require('./core/index.js');

const SUB_EXT = ['.srt', '.vtt', '.ass', '.ssa'];
const CONFIG_NAMES = ['.locagate.json', 'locagate.config.json'];

const HELP = [
  'LocaGate CLI ' + C.VERSION + ' — 字幕本地化质检（与网页端同一套规则引擎）',
  '',
  '命令',
  '  check <路径…>             文件 / 目录 / glob 均可，如 check ./subs -r "*.srt"',
  '  specs                     列出全部规范档位与出处',
  '  glossary <文件>           校验并预览外部术语表',
  '',
  '选项',
  '  --source <文件>           源语字幕，用于术语 / 漏译 / 语义对照',
  '  --spec <档位ID>           默认 vertical，可用 specs 查看全部',
  '  --fps <帧率>              覆盖档位帧率：23.976 / 24 / 25 / 30',
  '  --lang <语种>             EN / ES / ID / ZH…，默认从文件名识别',
  '  --terms <文件>            外部术语表：CSV / TSV / JSON',
  '  --config <文件>           项目配置，省略时自动查找 .locagate.json',
  '  --recursive, -r           目录递归',
  '  --ignore <规则…>          忽略规则，如 --ignore R10,R14（可重复写）',
  '  --json                    输出结构化 JSON，便于接 CI',
  '  --version, -v             显示版本',
  '',
  '退出码',
  '  0  无硬错误（可能有 soft 存疑）',
  '  1  存在硬错误',
  '  2  参数 / 文件 / 格式错误'
].join('\n');

/* ------------------------------------------------------------------ 参数 */

function args(argv) {
  const o = { _: [], ignore: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--version' || a === '-v') o.version = true;
    else if (a === '--recursive' || a === '-r') o.recursive = true;
    else if (a === '--spec') o.spec = argv[++i];
    else if (a === '--fps') o.fps = argv[++i];
    else if (a === '--lang') o.lang = argv[++i];
    else if (a === '--source') o.source = argv[++i];
    else if (a === '--terms') o.terms = argv[++i];
    else if (a === '--config') o.config = argv[++i];
    else if (a === '--ignore') o.ignore = o.ignore.concat(String(argv[++i] || '').split(/[,\s]+/));
    else if (a.indexOf('--') === 0) o.bad = a;
    else o._.push(a);
  }
  o.ignore = o.ignore.map(x => x.trim().toUpperCase()).filter(Boolean);
  return o;
}

function fail(msg) {
  process.stderr.write('LocaGate: ' + msg + '\n');
  process.exit(2);
}

function warn(msg) {
  process.stderr.write('LocaGate 提示：' + msg + '\n');
}

/* ------------------------------------------------------------------ 配置 */

function findConfig(cwd) {
  for (let i = 0; i < CONFIG_NAMES.length; i++) {
    const p = path.join(cwd, CONFIG_NAMES[i]);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function loadConfig(file, explicit) {
  if (!file) return { cfg: {}, file: null, dir: process.cwd() };
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) {
    if (explicit) fail('配置文件不存在：' + abs);
    return { cfg: {}, file: null, dir: process.cwd() };
  }
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { fail('配置文件不是合法 JSON：' + abs + ' — ' + e.message); }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) fail('配置文件须为对象：' + abs);
  return { cfg: cfg, file: abs, dir: path.dirname(abs) };
}

/**
 * 合并配置与命令行：命令行 > 配置文件 > 档位默认。
 * 配置里的相对路径一律相对配置文件所在目录解析，便于把项目搬家。
 */
function resolveOptions(o) {
  const auto = o.config ? null : findConfig(process.cwd());
  const conf = loadConfig(o.config || auto, !!o.config);
  const cfg = conf.cfg;

  const specId = o.spec || cfg.spec || 'vertical';
  if (!C.SPECS[specId]) fail('未知档位 ' + specId + '，可用：' + Object.keys(C.SPECS).join(', '));

  const overrides = Object.assign({},
    (cfg.specs && cfg.specs[specId]) || {},
    cfg.overrides || {});
  const spec = C.applyOverrides(C.specOf(specId), overrides);
  if (spec.unknownKeys && spec.unknownKeys.length) {
    warn('配置里有不认识的阈值字段，已忽略：' + spec.unknownKeys.join(', '));
  }

  const fpsRaw = o.fps != null ? o.fps : cfg.fps;
  if (fpsRaw != null) {
    const fps = +fpsRaw;
    if (!(fps > 0) || fps > 120) fail('帧率不合法：' + fpsRaw);
    spec.fps = fps;
    if (!overrides.minGap) spec.minGap = Math.round(1000 * C.minGapFrames(spec) / fps);
  }

  const pick = (v) => (v == null ? null : path.resolve(conf.dir, String(v)));
  const srcPath = o.source ? path.resolve(o.source) : pick(cfg.source);
  const termsPath = o.terms ? path.resolve(o.terms) : pick(cfg.terms);

  const ignore = o.ignore.slice();
  (cfg.ignore || []).forEach(r => {
    const v = String(r).trim().toUpperCase();
    if (v && ignore.indexOf(v) < 0) ignore.push(v);
  });

  return {
    specId: specId, spec: spec,
    fpsLocked: overrides.minGap != null,
    lang: o.lang || cfg.lang || null,
    source: srcPath, terms: termsPath,
    ignore: ignore,
    recursive: o.recursive || !!cfg.recursive,
    configFile: conf.file,
    termsList: []
  };
}

/* ------------------------------------------------------------------ 术语表 */

function loadTerms(file) {
  if (!file) return [];
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) fail('术语表不存在：' + abs);
  const ext = path.extname(abs).toLowerCase();
  const fmt = ext === '.json' ? 'json' : (ext === '.tsv' || ext === '.tab') ? 'tsv' : 'csv';
  let list;
  try { list = C.parseGlossary(fs.readFileSync(abs, 'utf8'), fmt); }
  catch (e) { fail('术语表解析失败：' + e.message); }
  if (!list.length) fail('术语表里没有可用条目（至少需要「源文,定名」两列）：' + abs);
  return list;
}

/* ------------------------------------------------------------------ 路径展开 */

function isSubtitle(p) {
  return SUB_EXT.indexOf(path.extname(p).toLowerCase()) >= 0;
}

function walk(dir, recursive) {
  const out = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (e) { return out; }
  entries.forEach(e => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (recursive && e.name !== 'node_modules' && e.name.charAt(0) !== '.') {
        walk(full, recursive).forEach(f => out.push(f));
      }
      return;
    }
    if (e.isFile() && isSubtitle(full)) out.push(full);
  });
  return out;
}

function escapeRe(s) { return s.replace(/[.+^${}()|[\]\\]/g, '\\$&'); }

function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += escapeRe(c);
  }
  return new RegExp('^' + re + '$');
}

function expandGlob(pattern) {
  const p = pattern.replace(/\\/g, '/');
  const cut = p.search(/[*?]/);
  const slash = p.lastIndexOf('/', cut);
  const base = slash >= 0 ? p.slice(0, slash) : '.';
  const absBase = path.resolve(base);
  const re = globToRegExp(p);
  const reAbs = globToRegExp(path.resolve(p).replace(/\\/g, '/'));
  return walk(absBase, true).filter(f => {
    const rel = path.relative(process.cwd(), f).replace(/\\/g, '/');
    return re.test(rel) || reAbs.test(f.replace(/\\/g, '/'));
  });
}

/** 把命令行给的路径展开成待检查的文件列表；单文件原样返回。 */
function expandTargets(targets, opts) {
  const files = [];
  const errors = [];
  targets.forEach(t => {
    const abs = path.resolve(t);
    if (fs.existsSync(abs)) {
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        const found = walk(abs, opts.recursive);
        if (!found.length) errors.push('目录里没有字幕文件：' + abs + (opts.recursive ? '' : '（试试 -r）'));
        found.forEach(f => files.push(f));
      } else {
        files.push(abs);
      }
      return;
    }
    if (/[*?]/.test(t)) {
      const found = expandGlob(t);
      if (!found.length) errors.push('glob 没有匹配到字幕文件：' + t);
      found.forEach(f => files.push(f));
      return;
    }
    errors.push('文件不存在：' + abs);
  });
  /* 去重，保持发现顺序，便于产出稳定可复现的报告 */
  const seen = {};
  const unique = files.filter(f => (seen[f] ? false : (seen[f] = 1)));
  return { files: unique, errors: errors };
}

/* ------------------------------------------------------------------ 单文件检查 */

function analyzeFile(abs, opt) {
  const text = fs.readFileSync(abs, 'utf8');
  const meta = C.detectMeta(path.basename(abs));
  const lang = String(opt.lang || meta.lang || 'EN').toUpperCase();

  const target = C.parseSubtitle(path.basename(abs), text);
  let srcCues = null;
  if (opt.source) {
    const sp = path.resolve(opt.source);
    srcCues = C.parseSubtitle(path.basename(sp), fs.readFileSync(sp, 'utf8'));
  }
  const cues = C.pairCues(srcCues, target);

  const skip = {};
  opt.ignore.forEach(r => { skip[r] = 1; });

  const issues = [];
  cues.forEach((cue, i) => {
    const ctx = { spec: opt.spec, lang: lang, dict: opt.termsList, prev: i > 0 ? cues[i - 1] : null };
    C.semanticScan(cue, { lang: lang }).forEach(m => {
      if (skip['S-' + m.type]) return;
      issues.push({
        cue: i + 1, tc: C.msToTC(cue.start), rule: 'S-' + m.type, level: 'soft',
        type: m.type, note: m.note, evidence: m.evidence
      });
    });
    C.lintCue(cue, ctx).forEach(x => {
      if (skip[x.rule]) return;
      issues.push({
        cue: i + 1, tc: C.msToTC(cue.start), rule: x.rule, level: x.level,
        type: x.type, note: x.note, term: x.term, expect: x.expect, by: x.by
      });
    });
  });

  const hard = issues.filter(x => x.level === 'hard').length;
  const soft = issues.filter(x => x.level === 'soft').length;
  const badCues = new Set(issues.filter(x => x.level === 'hard').map(x => x.cue)).size;

  return {
    summary: {
      file: path.basename(abs), path: abs, lang: lang,
      spec: opt.spec.name, fps: opt.spec.fps, minGapFrames: C.minGapFrames(opt.spec),
      cues: cues.length, hard: hard, soft: soft, hardCues: badCues,
      passRate: cues.length ? +(((cues.length - badCues) / cues.length) * 100).toFixed(1) : null
    },
    issues: issues
  };
}

function policyLine(opt) {
  const bits = [];
  if (opt.termsList.length) bits.push('术语表 ' + opt.termsList.length + ' 条');
  if (opt.configFile) bits.push('配置 ' + path.basename(opt.configFile));
  if (opt.ignore.length) bits.push('忽略 ' + opt.ignore.join('/'));
  return bits.length ? ' · ' + bits.join(' · ') : '';
}

function specLine(spec) {
  return '规范 单行 ' + spec.maxChar + ' 字 / ' + spec.maxCPS + ' cps / ' + spec.maxLines + ' 行 / ' +
    spec.fps + ' fps · 间隙 ≥' + C.minGapFrames(spec) + ' 帧';
}

/* ------------------------------------------------------------------ check */

function check(o) {
  const targets = o._.slice(1);
  if (!targets.length) fail('缺少字幕路径，见 --help');

  const opt = resolveOptions(o);
  opt.termsList = loadTerms(opt.terms);

  const exp = expandTargets(targets, opt);
  if (exp.errors.length) {
    exp.errors.forEach(e => process.stderr.write('LocaGate: ' + e + '\n'));
    if (!exp.files.length) process.exit(2);
  }
  const files = exp.files;
  const batch = files.length > 1;

  const results = [];
  files.forEach(f => {
    try {
      const r = analyzeFile(f, opt);
      results.push({ ok: true, file: r.summary.file, path: r.summary.path, summary: r.summary, issues: r.issues });
    } catch (e) {
      results.push({ ok: false, file: path.basename(f), path: f, error: e.message, summary: null, issues: [] });
    }
  });

  const broken = results.filter(r => !r.ok);
  const totals = {
    files: results.length,
    failed: broken.length,
    cues: results.reduce((n, r) => n + (r.summary ? r.summary.cues : 0), 0),
    hard: results.reduce((n, r) => n + (r.summary ? r.summary.hard : 0), 0),
    soft: results.reduce((n, r) => n + (r.summary ? r.summary.soft : 0), 0),
    hardFiles: results.filter(r => r.summary && r.summary.hard > 0).length
  };

  if (o.json) {
    const payload = batch
      ? { tool: 'LocaGate CLI', version: C.VERSION, mode: 'batch', spec: opt.spec.name,
          files: results.map(r => (r.ok ? r.summary : { file: r.file, error: r.error })),
          issues: results.map(r => ({ file: r.file, path: r.path, issues: r.issues })),
          totals: totals }
      : { tool: 'LocaGate CLI', version: C.VERSION, summary: results[0].summary, issues: results[0].issues };
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  } else if (!batch) {
    const r = results[0];
    if (!r.ok) {
      process.stderr.write('LocaGate: ' + r.file + ' 解析失败：' + r.error + '\n');
      process.exit(2);
    }
    const s = r.summary;
    const head = [
      'LocaGate CLI ' + C.VERSION,
      '文件 ' + s.file + ' · ' + opt.spec.name + ' · ' + s.lang + policyLine(opt),
      specLine(opt.spec),
      '结果 ' + s.cues + ' 条字幕 · 硬错误 ' + s.hard + ' · 存疑 ' + s.soft + ' · 字幕通过率 ' + s.passRate + '%',
      ''
    ];
    process.stdout.write(head.join('\n'));
    if (!r.issues.length) process.stdout.write('未发现问题。\n');
    else r.issues.slice(0, 200).forEach(x => {
      process.stdout.write('[' + (x.level === 'hard' ? '硬' : '存') + '] ' + x.rule +
        ' #' + x.cue + ' ' + x.tc + ' ' + x.note + '\n');
    });
    if (r.issues.length > 200) {
      process.stdout.write('… 另有 ' + (r.issues.length - 200) + ' 条，用 --json 获取完整结果\n');
    }
  } else {
    const lines = [
      'LocaGate CLI ' + C.VERSION,
      '批量 ' + totals.files + ' 个文件 · ' + opt.spec.name + policyLine(opt),
      specLine(opt.spec),
      ''
    ];
    const width = Math.min(34, Math.max(...results.map(r => r.file.length), 8));
    results.forEach(r => {
      if (!r.ok) {
        lines.push('✘ ' + r.file.padEnd(width) + '  解析失败：' + r.error);
        return;
      }
      const s = r.summary;
      const flag = s.hard > 0 ? '✘' : '✔';
      lines.push(flag + ' ' + s.file.padEnd(width) + '  硬 ' + String(s.hard).padStart(3) +
        '  存 ' + String(s.soft).padStart(3) + '  通过率 ' + String(s.passRate).padStart(5) + '%  ' +
        s.cues + ' 条');
    });
    lines.push('');
    lines.push('合计 字幕 ' + totals.cues + ' 条 · 硬错误 ' + totals.hard + ' · 存疑 ' + totals.soft +
      ' · 有硬错误文件 ' + totals.hardFiles + '/' + results.length +
      (totals.failed ? ' · 解析失败 ' + totals.failed : ''));
    process.stdout.write(lines.join('\n') + '\n');
  }

  const hardFiles = totals.hard > 0 || totals.failed > 0;
  process.exit(hardFiles ? 1 : 0);
}

/* ------------------------------------------------------------------ specs / glossary */

function listSpecs() {
  process.stdout.write('LocaGate 规范档位\n\n');
  Object.keys(C.SPECS).forEach(k => {
    const s = C.SPECS[k];
    process.stdout.write(k.padEnd(14) + s.name + '\n' +
      '  ' + s.maxChar + ' 字符 / ' + s.maxLines + ' 行 / ' + s.maxCPS + ' cps / ' + s.fps + ' fps / 间隙 ≥' + C.minGapFrames(s) + ' 帧\n' +
      '  出处：' + s.meta.src + (s.meta.url ? '\n  ' + s.meta.url : '') + '\n\n');
  });
  process.exit(0);
}

function glossary(o) {
  const file = o._[1];
  if (!file) fail('缺少术语表路径，见 --help');
  const list = loadTerms(file);
  const withBad = list.filter(t => t.bad && t.bad.length);
  process.stdout.write('LocaGate 术语表\n\n');
  process.stdout.write('文件 ' + path.basename(path.resolve(file)) + ' · 条目 ' + list.length +
    ' 条 · 含禁用写法 ' + withBad.length + ' 条\n\n');
  list.slice(0, 50).forEach(t => {
    process.stdout.write('  ' + (t.src || '（不限源文）').padEnd(18) + '→ ' + t.expect +
      (t.bad.length ? '   禁用：' + t.bad.join(' / ') : '') + '\n');
  });
  if (list.length > 50) process.stdout.write('  … 另有 ' + (list.length - 50) + ' 条\n');
  const noSrc = list.filter(t => !t.src && !t.bad.length).length;
  if (noSrc) warn(noSrc + ' 条只有定名、没有源文也没禁用写法，源文对齐时无法触发，建议补「源文」列');
  process.stdout.write('\n');
  process.exit(0);
}

/* ------------------------------------------------------------------ 入口 */

const o = args(process.argv.slice(2));
if (o.version) { process.stdout.write(C.VERSION + '\n'); process.exit(0); }
if (o.help) { process.stdout.write(HELP + '\n'); process.exit(0); }
if (o.bad) fail('未知选项 ' + o.bad);
const cmd = o._[0];
if (cmd === 'specs') listSpecs();
else if (cmd === 'glossary') glossary(o);
else if (cmd === 'check') check(o);
else { process.stdout.write(HELP + '\n'); process.exit(cmd ? 2 : 0); }
