#!/usr/bin/env node
/*!
 * LocaGate CLI —— 与浏览器/演示页共用 core/index.js，零运行时依赖。
 * 用法：
 *   locagate check <文件|目录|glob> [选项]
 *   locagate specs
 *   locagate glossary <术语表>      校验并预览词表
 *   locagate rhythm <文件>           节奏统计：时长/间隙/连续对白等可量化指标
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
  '                            格式按内容探测；.txt 等扩展名只要内容是合法字幕也会被接受',
  '  specs                     列出全部规范档位与出处',
  '  glossary <文件>           校验并预览外部术语表',
  '  rhythm <文件>             节奏统计（仅可量化指标，不评节奏好坏）',
  '  demo                      跑一遍包内自带的合成示例（确认装好了）',
  '',
  '选项',
  '  --source <文件>           源语字幕，用于术语 / 漏译 / 语义对照；不存在 / 不可读时报 E_SOURCE',
  '  --spec <档位ID>           默认 vertical，可用 specs 查看全部',
  '  --fps <帧率>              覆盖档位帧率：任意正数（≤120）；非常用值会标注',
  '  --lang <语种>             AR/DE/EN/ES/FR/ID/IT/JA/KO/MS/PT/TH/VI/ZH，默认从文件名识别',
  '                            拼错会退出 2；CN 按 ZH 处理',
  '  --terms <文件>            外部术语表：CSV / TSV / JSON',
  '  --config <文件>           项目配置，省略时自动查找 .locagate.json',
  '  --encoding <编码>         强制输入编码：utf8 / gbk / gb18030 / big5 / utf-16le…',
  '                           默认按 BOM 识别；无 BOM 且解码失败时报错，不静默放行',
  '  --recursive, -r           目录递归',
  '  --ignore <规则…>          忽略规则，如 --ignore R10,R14（可重复写）',
  '                            只隐藏条目：内容类硬错误忽略后退出码可降为 0，',
  '                            但格式坏条仍退出 2（--ignore 不能放行坏文件）',
  '  --max-issues <N>          终端最多列出 N 条问题，0 = 不限（默认 200；批量同样生效）',
  '  --no-hints                关闭 stderr 提示（中文默认档位等），不影响判定与退出码',
  '  --allow-fail              译文硬错误也退出 0（仅供 demo / CI 冒烟；格式与路径错误仍退出 2）',
  '  --json                    输出结构化 JSON，便于接 CI',
  '  --version, -v             显示版本',
  '',
  '退出码',
  '  0  无硬错误（可能有 soft 存疑）',
  '  1  存在硬错误（译文内容不合格）',
  '  2  参数 / 文件 / 格式 / 编码错误（含单条时间码或 ASS 字段坏掉、命令拼错、裸跑无命令）'
].join('\n');

/* ------------------------------------------------------------------ 参数 */

function args(argv) {
  const o = { _: [], ignore: [] };
  /* -- 之后的参数一律当文件路径，让以 - 开头的文件名也能传入 */
  let literal = false;
  const need = (name, i) => {
    const v = argv[i + 1];
    if (literal || v == null || v === '' || /^--/.test(v)) {
      fail('选项 ' + name + ' 缺少参数值');
    }
    return argv[++i];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (literal) { o._.push(a); continue; }
    if (a === '--') { literal = true; }
    else     if (a === '--json') { o.json = true; jsonMode = true; }
    else     if (a === '--no-hints') { o.noHints = true; noHints = true; }
    else if (a === '--allow-fail') { o.allowFail = true; allowFail = true; }
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--version' || a === '-v') o.version = true;
    else if (a === '--recursive' || a === '-r') o.recursive = true;
    else if (a === '--spec') o.spec = need(a, i++);
    else if (a === '--fps') o.fps = need(a, i++);
    else if (a === '--lang') o.lang = need(a, i++);
    else if (a === '--source') o.source = need(a, i++);
    else if (a === '--terms') o.terms = need(a, i++);
    else if (a === '--config') o.config = need(a, i++);
    else if (a === '--encoding') o.encoding = need(a, i++);
    else if (a === '--ignore') o.ignore = o.ignore.concat(String(need(a, i++)).split(/[,\s]+/));
    else if (a === '--max-issues') {
      const v = String(need(a, i++));
      if (!/^\d+$/.test(v)) fail('--max-issues 需要一个非负整数，收到 ' + JSON.stringify(v) + '（0 表示不限）');
      o.maxIssues = +v;
    }
    else if (a.indexOf('--') === 0) o.bad = a;
    else o._.push(a);
  }
  o.ignore = o.ignore.map(x => x.trim().toUpperCase()).filter(Boolean);
  return o;
}

/* --json 是给 CI 用的。原来参数/文件错误只往 stderr 打纯文本，stdout 空着，
   `JSON.parse` 直接抛——写自动化的人得为「正常」和「出错」写两套解析（五审 L-01）。
   现在出错也出 JSON（stdout），人读的那行照旧进 stderr，两边都不丢。 */
/* 用 args() 解析后的结果判断 JSON 模式，不扫原始 argv：
   `check -- --json` 里 --json 是字面文件名，原始 argv 扫描会误开 JSON 输出（六审 C6）。 */
let jsonMode = false;
/* L-04：中文默认档位等提示每次 ZH 运行都写 stderr，--json 的 CI 日志里是噪音。
   --no-hints 全局关掉提示（不影响 fail / 规则判定），由 args() 解析时设置。 */
let noHints = false;
/* L-05：demo 跑的是故意有问题的样本，默认 exit 1 对新手/CI 模板不友好。
   --allow-fail 只把「内容硬错误」的退出码压到 0；格式/路径错误仍是 2，
   不让一个选项把「工具坏了」也一起吞掉。 */
let allowFail = false;

function fail(msg, code) {
  if (jsonMode) {
    process.stdout.write(JSON.stringify({
      tool: 'LocaGate CLI', version: C.VERSION, ok: false,
      error: { code: code || 'E_CLI', message: msg }
    }, null, 2) + '\n');
  }
  process.stderr.write('LocaGate: ' + msg + '\n');
  process.exit(2);
}

/* 带机器可读错误码的内部异常。per-file catch 会把 code 原样放进 JSON 的
   error 对象，避免所有解析失败都被压成同一句字符串。 */
function codedError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/* 七审 M-02：原来所有 stderr 都走 warn()，--no-hints 一刀切。用户拿它压 CI 噪音时，
   把「配置写错被忽略」「GBK 兜底解码」「未知 ignore」这类**影响判定可信度**的警告
   一起藏了，拿到看似干净、实际配置未生效的结果。现在分两类：
   - hint()    使用建议 / 语种别名 / 自动切档 / demo 说明 —— --no-hints 可关；
   - warning() 配置非法 / 编码兜底 / 未知字段 —— 始终输出，不受 noHints 影响。
   前缀也分开（提示 / 警告），CI 可以只按警告做门禁。 */
function hint(msg) {
  if (noHints) return;
  process.stderr.write('LocaGate 提示：' + msg + '\n');
}
function warning(msg) {
  process.stderr.write('LocaGate 警告：' + msg + '\n');
}

const ENC_LABEL = {
  'utf-8': 'utf-8', utf8: 'utf-8', gbk: 'gbk', gb18030: 'gb18030', gb2312: 'gbk',
  big5: 'big5', 'utf-16le': 'utf-16le', 'utf-16be': 'utf-16be',
  latin1: 'latin1', 'windows-1252': 'windows-1252', 'iso-8859-1': 'iso-8859-1'
};

function countBad(s) { return (s.match(/\uFFFD/g) || []).length; }

function decodeWith(buf, label) {
  try { return new TextDecoder(label, { fatal: false }).decode(buf); }
  catch (e) { return null; }
}

/**
 * 读文本并判定编码。返回 { text, encoding, replaced, ratio, broke }。
 * broke = true 表示无法可靠解码——调用方必须判为解析失败（退出码 2），
 * 不能继续给出「未发现问题 / 通过率 100%」。这是 2026-11-27 独立审查 H-04 的根因：
 * GB2312 中文字幕被当 UTF-8 读成乱码后仍报「满分通过」，CI 里 stderr 又被丢弃。
 */
function decodedInfo(text, encoding, originalBad) {
  const bad = countBad(text);
  const ratio = text.length ? bad / text.length : 0;
  /* 任何 U+FFFD 都意味着这次解码有字节没解出来。不能再用「至少 5 处」兜底：
     短句里 1–3 个坏字节会被清零，最后给出 encoding:utf-8、passRate:100。
     合法的 U+FFFD 文本极少；若真有，请显式指定编码并自行确认替换字符的语义。 */
  return {
    text: text,
    encoding: encoding,
    replaced: originalBad == null ? bad : originalBad,
    ratio: ratio,
    broke: bad > 0
  };
}

function readTextInfo(abs, opts) {
  const o = opts || {};
  const buf = fs.readFileSync(abs);
  const base = path.basename(abs);

  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) {
    return decodedInfo(buf.slice(3).toString('utf8'), 'utf-8');
  }
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
    return decodedInfo(decodeWith(buf.slice(2), 'utf-16le') || '', 'utf-16le');
  }
  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) {
    const swapped = Buffer.from(buf.slice(2));
    for (let i = 0; i + 1 < swapped.length; i += 2) {
      const t = swapped[i]; swapped[i] = swapped[i + 1]; swapped[i + 1] = t;
    }
    return decodedInfo(decodeWith(swapped, 'utf-16le') || '', 'utf-16be');
  }

  if (o.encoding) {
    const label = ENC_LABEL[String(o.encoding).toLowerCase()] || String(o.encoding);
    const forced = decodeWith(buf, label);
    if (forced == null) fail('不支持的编码：' + o.encoding + '（可用：' + Object.keys(ENC_LABEL).join(', ') + '）');
    return decodedInfo(forced, label);
  }

  const utf8 = buf.toString('utf8');
  const bad = countBad(utf8);
  const ratio = utf8.length ? bad / utf8.length : 0;
  /* 不再用 bad>=5 的硬门槛。GBK 短句通常只有 2–8 个坏字节，旧门槛会让
     windows-1252 法语短句、短中文 GBK 都静默通过。 */
  if (bad === 0) return decodedInfo(utf8, 'utf-8');

  if (o.allowGb) {
    const gbk = decodeWith(buf, 'gbk');
    if (gbk != null && countBad(gbk) === 0) {
      warning(base + ' 不是 UTF-8，已按 GBK/GB18030 解码（原 ' + bad + ' 处无法解码）。' +
        '建议另存为 UTF-8，避免不同工具结果不一致');
      return decodedInfo(gbk, 'gbk', bad);
    }
  }
  return {
    text: utf8,
    encoding: 'unknown',
    replaced: bad,
    ratio: ratio,
    broke: true
  };
}

/** 兼容旧调用：只要文本。配置 / 术语表用它，编码问题不阻断。 */
function readTextSmart(abs, opts) {
  return readTextInfo(abs, opts).text;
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
  try { cfg = JSON.parse(readTextSmart(abs)); }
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

  /* M-03：中文默认档位不能再是拉丁标定的 vertical。同一份中文稿在默认档位下
     4 硬、显式 zh_vertical 下 5 硬，交付口径随「有没有加 --spec」漂移。用户没指定
     spec 且语种是中文时自动切到 zh_vertical（经验起点），并把这件事写进 JSON 的
     specFallback 供 CI 判定。语种判定要提前到这里，因为 specId 在下面就要用。
     这里只取判定结果，不 fail/warn——正式校验与提示仍由下面的 --lang 块统一处理，
     避免同一个错误说两遍。 */
  const earlyLangRaw = o.lang || cfg.lang || null;
  const earlyLang = earlyLangRaw ? C.resolveLang(earlyLangRaw) : null;
  const specFallback = !!(earlyLang && C.isZhLang(earlyLang.lang)) && !(o.spec || cfg.spec);
  const specId = o.spec || cfg.spec || (specFallback ? 'zh_vertical' : 'vertical');
  /* C.SPECS 是普通对象，toString / constructor / __proto__ 都能取到「真值」，
     旧判断放行后报「配置里的帧率不合法：undefined」，把人引向配置而不是档位名（六审 C8）。 */
  if (!Object.prototype.hasOwnProperty.call(C.SPECS, specId)) {
    fail('未知档位 ' + specId + '，可用：' + Object.keys(C.SPECS).join(', '));
  }
  /* 配置里的 specs 只允许覆盖已存在的档位；写了不存在的档位名以前静默忽略，
     用户会以为自定义档位生效了（独立审查 M-05）。用 getOwnPropertyNames 而不是
     Object.keys，才能把 JSON 里的 "__proto__" 也纳入检查。 */
  if (cfg.specs && typeof cfg.specs === 'object') {
    const unknownSpec = Object.getOwnPropertyNames(cfg.specs).filter(k => !C.SPECS[k]);
    if (unknownSpec.length) {
      warning('配置 specs 里有不存在的档位名，已忽略：' + unknownSpec.join(', ') +
        '（可用：' + Object.keys(C.SPECS).join(', ') + '）');
    }
  }

  const specFromUser = !!(o.spec || cfg.spec);

  const overrides = Object.assign({},
    (cfg.specs && cfg.specs[specId]) || {},
    cfg.overrides || {});
  const spec = C.applyOverrides(C.specOf(specId), overrides);
  if (spec.unknownKeys && spec.unknownKeys.length) {
    warning('配置里有不认识的阈值字段，已忽略：' + spec.unknownKeys.join(', '));
  }
  if (spec.invalidKeys && spec.invalidKeys.length) {
    warning('配置里这些阈值不是有效的正数，已忽略：' + spec.invalidKeys.join(', '));
  }
  if (!(spec.fps > 0) || spec.fps > 120) fail('配置里的帧率不合法：' + spec.fps);

  const fpsRaw = o.fps != null ? o.fps : cfg.fps;
  if (fpsRaw != null) {
    const fps = +fpsRaw;
    if (!(fps > 0) || fps > 120) fail('帧率不合法：' + fpsRaw);
    spec.fps = fps;
    if (overrides.minGap == null) spec.minGap = Math.round(1000 * C.minGapFrames(spec) / fps);
  }

  const pick = (v) => (v == null ? null : path.resolve(conf.dir, String(v)));
  const srcPath = o.source ? path.resolve(o.source) : pick(cfg.source);
  const termsPath = o.terms ? path.resolve(o.terms) : pick(cfg.terms);

  const ignore = o.ignore.slice();
  (cfg.ignore || []).forEach(r => {
    const v = String(r).trim().toUpperCase();
    if (v && ignore.indexOf(v) < 0) ignore.push(v);
  });
  /* H-4：未知规则号静默接受会让人以为屏蔽成功、据此放行本该退回的字幕。
     合法集合 = R01..R20 + 语义层 S-/M- 前缀（类型名不做枚举，交给 core 自行扩展）。 */
  const known = {};
  Object.keys(C.RULES).forEach(k => { known[k] = 1; });
  const unknownIgnore = ignore.filter(r => !known[r] && !/^[SM]-.+$/.test(r));
  if (unknownIgnore.length) {
    warning('以下忽略项不是有效的规则号，未生效：' + unknownIgnore.join(', '));
  }

  /* H-5：配置顶层的阈值字段（如直接写 maxChar）此前被静默忽略，与 README「字段名写错会明确提示」相反。
     顶层合法的键只有这些；其余若属于 SPEC_KEYS，说明放错了层级，明确提示应写进 overrides。 */
  const CFG_TOP = ['spec', 'fps', 'lang', 'source', 'terms', 'recursive', 'ignore', 'overrides', 'specs', 'encoding'];
  const stray = Object.getOwnPropertyNames(cfg).filter(k => CFG_TOP.indexOf(k) < 0);
  if (stray.length) {
    const misplaced = stray.filter(k => C.SPEC_KEYS.indexOf(k) >= 0);
    const others = stray.filter(k => misplaced.indexOf(k) < 0);
    if (misplaced.length) {
      warning('配置里的阈值字段 ' + misplaced.join(', ') + ' 写在了顶层，未生效；请移到 "overrides" 或 "specs.<档位ID>" 内');
    }
    if (others.length) {
      warning('配置里有不认识的顶部字段，已忽略：' + others.join(', '));
    }
  }

  /* --lang 拼错不能静默按「非中文」跑：中文用户写 CN（国家码）是高频笔误，
     一次拼错就把中文规则整组关掉、再给每行补一条「残留汉字」，通过率归零还看不出原因
     （五审 M-02）。别名先归一（CN/CHS/CHT → ZH），未知值直接退出 2 并给出最接近的合法值。 */
  const langRaw = o.lang || cfg.lang || null;
  let lang = null;
  if (langRaw) {
    const rl = C.resolveLang(langRaw);
    if (!rl.known) {
      const near = C.KNOWN_LANGS
        .map(x => ({ x: x, d: C.editDistance(rl.lang.toLowerCase(), x.toLowerCase()) }))
        /* 两字母的语种码彼此编辑距离最多 2，阈值照搬命令建议就会把整张表列出来
           （「ZZ」会建议全部 14 个）。短码只认一位之差。 */
        .filter(it => it.d <= (rl.lang.length <= 2 ? 1 : 2)).map(it => it.x);
      fail('--lang 不认识「' + langRaw + '」' +
        (near.length ? '，是不是 ' + near.join(' / ') + '？' : '') +
        '\n可接受的值：' + C.KNOWN_LANGS.join(' / ') + '（也可写 zh-CN / pt-BR 这类带地区的写法）' +
        '\n提示：中文的语种码是 ZH；CN 是国家码，会被当成 ZH 处理。');
    }
    /* L-01：CHS / CHT / ZHO 是旧写法而不是「国家码」，对它们说「CN 是国家码」
       是把一种别名解释成另一种，用户照着记反而更乱。按实际输入分支措辞。 */
    if (rl.alias) {
      const why = /^cn$/i.test(langRaw) ? 'CN 是国家码'
        : /^zh[-_]?h(ans|ant)$/i.test(langRaw) || /^zh[-_]?cn$/i.test(langRaw) ? '带地区的写法'
          : '旧写法';
      hint('--lang ' + langRaw + ' 按 ' + rl.alias + ' 处理（' + why + '，语种码是 ZH）');
    }
    lang = rl.lang;
  }
  const enc = o.encoding || cfg.encoding || null;
  if (specFallback) {
    hint('中文译文未指定 --spec，已自动切到 zh_vertical（20 字 / 12 cps，经验起点）；' +
      '要按平台规范交付请显式加 --spec（manju 等）。此选择已写入 JSON 的 specFallback。');
  }

  return {
    specId: specId, spec: spec,
    /* M-03：ZH 且未显式指定 spec 时自动切中文档位，CI 需要能从 JSON 判定
       「这次结论是默认回落还是用户指定」，不能只靠 stderr 的一行提示。 */
    specFallback: specFallback,
    /* 二轮审查 A6：区分「用户显式 --spec vertical」与「默认 vertical」，
       后者在文件名识别为中文时要按文件切 zh_vertical，前者必须尊重。 */
    specExplicit: specFromUser,
    specOverrides: overrides,
    fpsLocked: overrides.minGap != null,
    lang: lang,
    source: srcPath, terms: termsPath,
    ignore: ignore,
    encoding: enc,
    recursive: o.recursive || !!cfg.recursive,
    configFile: conf.file,
    /* 纯显示参数，不参与规则判定，但必须透传——resolveOptions 返回新对象，
       漏一个键就等于这个选项静默失效（本轮 --max-issues 第一版就踩了）。 */
    maxIssues: o.maxIssues,
    termsList: []
  };
}

/* ------------------------------------------------------------------ 术语表 */

function loadTerms(file) {
  if (!file) return [];
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) fail('术语表不存在：' + abs, 'E_TERMS');
  const ext = path.extname(abs).toLowerCase();
  const fmt = ext === '.json' ? 'json' : (ext === '.tsv' || ext === '.tab') ? 'tsv' : 'csv';
  let list;
  try { list = C.parseGlossary(readTextSmart(abs), fmt); }
  catch (e) { fail('术语表解析失败：' + e.message, 'E_TERMS'); }
  if (!list.length) fail('术语表里没有可用条目（至少需要「源文,定名」两列）：' + abs, 'E_TERMS');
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
      /* 吞掉连续的星号：任意数量的双星只产生一个 .*。
         若每段都生成 .*，失败匹配时指数回溯，CLI 会挂死。 */
      let n = 0;
      while (glob[i + n] === '*') n++;
      const doubleStar = n >= 2;
      i += n - 1;
      if (doubleStar) {
        if (!re.endsWith('.*')) re += '.*';
        if (glob[i + 1] === '/') i++;
      } else {
        if (!re.endsWith('[^/]*')) re += '[^/]*';
      }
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
  /* 八审 M-04：batch 不能按「展开后文件数」判断。目录/glob/多路径即使只展开出
     一个文件，调用方也明确是在做批量检查，JSON 必须是 mode=batch + totals；
     否则 `check ./subs --json` 在单集目录下会退回单文件形状，CI 读 totals 得到
     undefined（undefined > 0 为 false，坏文件被当成功）。 */
  let batch = targets.length > 1;
  targets.forEach(t => {
    const abs = path.resolve(t);
    if (fs.existsSync(abs)) {
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        batch = true;
        const found = walk(abs, opts.recursive);
        if (!found.length) errors.push('目录里没有字幕文件：' + abs + (opts.recursive ? '' : '（试试 -r）'));
        found.forEach(f => files.push(f));
      } else {
        files.push(abs);
      }
      return;
    }
    if (/[*?]/.test(t)) {
      batch = true;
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
  return { files: unique, errors: errors, batch: batch };
}

/* ------------------------------------------------------------------ 单文件检查 */

function analyzeFile(abs, opt) {
  const name = path.basename(abs);
  const meta = C.detectMeta(name);
  const lang = String(opt.lang || meta.lang || 'EN').toUpperCase();

  /* M-03 二轮审查 A6：文件名自动识别为中文（未给 --lang）时，之前仍按全局
     vertical 跑（同一份 zh_demo.zh.srt：显式 --lang ZH 得 5 硬、光靠文件名
     识别只有 4 硬）。用户既没指定 spec、也没指定 lang 时，按本文件识别出的
     语种选默认档位；批量混排的中英文件因此各走各的档位，不会被一刀切。
     用户显式指定了 --spec 或 --lang 时一律尊重，不在这里改。 */
  let spec = opt.spec;
  let specIdUsed = opt.specId;
  /* 七审 M-01：上轮 A6 只改了这里的判定 spec，却没把「本文件实际用了什么档位」回灌给
     终端头/批量头/JSON 顶层，于是同一屏「报告 38 字、规则按 20 字」。这里显式记下
     effective spec 三要素（档位对象 / 档位名 / 是否自动回落），供所有出口共用。 */
  /* 回落有两条路径：--lang ZH 在 resolveOptions 里已切档（opt.specFallback 为真），
     文件名识别在这里切档。summary 要把两条都算上，否则顶层说 true、files[] 说 false。 */
  let specFallbackUsed = !!opt.specFallback;
  if (!opt.specExplicit && !opt.lang && C.isZhLang(meta.lang) && opt.specId === 'vertical') {
    /* 用与全局档位相同的 overrides 构造，避免项目级阈值在自动切档时丢失。 */
    spec = C.applyOverrides(C.specOf('zh_vertical'), opt.specOverrides || {});
    specIdUsed = 'zh_vertical';
    specFallbackUsed = true;
  }

  /* 中文场景或无 BOM 的 GBK 允许自动按 GBK 兜底解码；其他语言解码不了就直接判失败，
     绝不把乱码当内容跑规则（H-04）。 */
  const forceEnc = opt.encoding || '';
  let info;
  try {
    info = readTextInfo(abs, {
      encoding: opt.encoding || null,
      allowGb: C.isZhLang(lang) || /^gb/i.test(forceEnc)
    });
  } catch (e) {
    throw codedError('E_PARSE', '读取目标字幕失败：' + e.message);
  }
  if (info.broke) {
    throw codedError('E_ENCODING', '编码无法识别（' + info.replaced + ' 处无法解码，约 ' +
      (info.ratio * 100).toFixed(1) + '%）：常见于 GBK / windows-1252 / 无 BOM 的 UTF-16。' +
      '请另存为 UTF-8，或用 --encoding 指定（如 --encoding gbk）；' +
      (C.isZhLang(lang) ? '' : '中文字幕加 --lang ZH 也会自动按 GBK 兜底解码。'));
  }
  const text = info.text;

  let target;
  try {
    target = C.parseSubtitle(name, text);
  } catch (e) {
    throw codedError('E_PARSE', e.message);
  }
  let srcCues = null;
  let srcEncoding = '';
  if (opt.source) {
    const sp = path.resolve(opt.source);
    let sinfo;
    try {
      sinfo = readTextInfo(sp, { encoding: opt.encoding || null, allowGb: C.isZhLang(lang) || /^gb/i.test(forceEnc) });
    } catch (e) {
      throw codedError('E_SOURCE', '源文字幕读取失败：' + path.basename(sp) + '（' + e.message + '）');
    }
    if (sinfo.broke) {
      throw codedError('E_SOURCE', '源文字幕编码无法识别：' + path.basename(sp) +
        '（' + sinfo.replaced + ' 处无法解码；可用 --encoding 指定编码）');
    }
    if (sinfo.encoding !== 'utf-8') srcEncoding = sinfo.encoding;
    try {
      srcCues = C.parseSubtitle(path.basename(sp), sinfo.text);
    } catch (e) {
      throw codedError('E_SOURCE', '源文字幕解析失败：' + path.basename(sp) + '（' + e.message + '）');
    }
  }
  const cues = C.pairCues(srcCues, target);

  const skip = {};
  opt.ignore.forEach(r => { skip[r] = 1; });

  const issues = [];
  const formatCues = new Set();
  /* 解析失败的条目没有可用的毫秒值：格式化后必然是 00:00:00,000，指不到出问题的那一行。
     所以报告里的 tc 一律回显原始时间码行（复审 2026-11-27 H2-01）。 */
  const tcOf = cue => (cue.parseError && cue.rawTc) ? cue.rawTc : C.msToTC(cue.start);
  cues.forEach((cue, i) => {
    const ctx = { spec: spec, lang: lang, dict: opt.termsList, prev: i > 0 ? cues[i - 1] : null };
    /* 解析失败的条目连时间轴都不可信，正文也常是空的：语义层在它身上只会产噪声。
       内容类规则同样由 lintCue 前置短路跳过，只留 R02（三审 M2）。 */
    if (!cue.parseError) {
      C.semanticScan(cue, { lang: lang }).forEach(m => {
        if (skip['S-' + m.type]) return;
        issues.push({
          cue: i + 1, tc: tcOf(cue), rule: 'S-' + m.type, level: 'soft',
          type: m.type, note: m.note, text: cue.tgt, evidence: m.evidence
        });
      });
    }
    C.lintCue(cue, ctx).forEach(x => {
      /* 格式坏条计数用全量 R02，不受 --ignore 影响；显示列表仍按 ignore 过滤。
         DUR_TOO_SHORT 是 soft，不计入格式坏条。 */
      if (x.rule === 'R02' && x.level === 'hard' && x.code !== 'DUR_TOO_SHORT') formatCues.add(i);
      if (skip[x.rule]) return;
      issues.push({
        cue: i + 1, tc: tcOf(cue), rule: x.rule, level: x.level,
        /* text 是这条译文的完整副本：note 里的引文为了行宽会截断，JSON 里得留全的（四审 L-10）。 */
        type: x.type, note: x.note, text: x.text, term: x.term, expect: x.expect, by: x.by,
        /* 只有 R02 有：机器可读的原因码（TC_PARSE / TC_ORDER / ASS_COLS / ASS_NO_FORMAT /
           ASS_TEXT_NOT_LAST）。给人看的短句在终端按它查表，CI 也可以直接分类统计。 */
        code: x.code,
        /* 终端只显示截断后的 tc；完整原始行放在这里，只在 --json 出现（undefined 会被省略）。 */
        raw: cue.rawLine || undefined
      });
    });
  });

  const hard = issues.filter(x => x.level === 'hard').length;
  const soft = issues.filter(x => x.level === 'soft').length;
  const badCues = new Set(issues.filter(x => x.level === 'hard').map(x => x.cue)).size;
  /* 条目级格式错误：时间码 / ASS 字段坏掉，条目本身不可用。
     这类问题与「整文件解不出来」同属格式错误，退出码必须是 2（复审 2026-11-27 M2-03）。 */
  /* 格式坏条按 cue 的 parseError 独立统计，不能数 issues 里的 R02：
     `--ignore R02` 隐藏了条目，文件本身还是坏的，退出码必须仍是 2（六审 C9）。 */
  const formatErrors = Math.max(cues.filter(c => c.parseError).length, formatCues.size);

  return {
    /* spec 对象本身也要交给调用方：终端头必须用「实际判定用的档位」打印 maxChar，
       不能用全局 opt.spec（七审 M-01）。summary 里放的是给人看的 name/id，这里是算规则
       用的完整对象，两者必须同源。 */
    spec: spec, specId: specIdUsed, specFallback: specFallbackUsed,
    summary: {
      file: name, path: abs, lang: lang, specId: specIdUsed, specFallback: specFallbackUsed,
      spec: spec.name, fps: spec.fps, minGapFrames: C.minGapFrames(spec),
      cues: cues.length, hard: hard, soft: soft, hardCues: badCues, formatErrors: formatErrors,
      passRate: cues.length ? +(((cues.length - badCues) / cues.length) * 100).toFixed(1) : null,
      encoding: info.encoding,
      srcEncoding: srcEncoding || undefined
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

/* 常见帧率：命中就照原样打印；没命中也照常算，但明确标「非标准」——
   旧实现只列四个值、却默默接受任意正数，23.9 fps 的输出看起来和 25 fps 一样权威
   （四审 L-11）。拦不拦是取值问题，标不标是诚实问题：不拦就必须标。
   23.98 / 29.970 是同一批帧率的常见写法（工程里就写 23.98），按同一值处理，
   不能让「写法不同」被读成「帧率有问题」（五审 L-06）。 */
const COMMON_FPS = [23.976, 23.98, 24, 25, 29.97, 29.970, 30, 48, 50, 59.94, 59.940, 60];

function fpsText(fps) {
  const f = +fps;
  const known = COMMON_FPS.some(x => Math.abs(x - f) < 1e-6);
  return f + ' fps' + (known ? '' : '（非标准帧率）');
}

function specLine(spec) {
  return '规范 单行 ' + spec.maxChar + ' 字 / ' + spec.maxCPS + ' cps / ' + spec.maxLines + ' 行 / ' +
    fpsText(spec.fps) + ' · 间隙 ≥' + C.minGapFrames(spec) + ' 帧';
}

/* ---------------------------------------------------------------- 终端显示 */

/* tc 列截断：坏条回显的是整行原文，不截会撑爆终端。JSON 里保留完整值（三审 M2）。 */
function clip(s, n) {
  const str = String(s == null ? '' : s);
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
}

/* 中日韩与全角标点在等宽终端里占两列。按「字符数」裁剪的结果是：100 个汉字 = 200 列，
   一条 148 列的明细在 120 列的终端里折成两行，前缀和说明被撕开（五审 L-04）。
   所以裁剪按显示列算，超出预算就截。 */
/* L-02：批量表按显示列补空格，不按 UTF-16 长度。
   中英文文件名混排时 `episode-02.srt`（14 列）与 `第一集.srt`（14 列显示宽度但只有
   7 个码元）用 .padEnd 会差 5 列，通过率列参差不齐。 */
function padDisplay(s, cols) {
  const str = String(s == null ? '' : s);
  const pad = cols - dispWidth(str);
  return pad > 0 ? str + ' '.repeat(pad) : str;
}

function dispWidth(s) {
  let w = 0;
  for (const ch of String(s == null ? '' : s)) {
    const c = ch.codePointAt(0);
    w += (c >= 0x1100 && (c <= 0x115F || (c >= 0x2E80 && c <= 0xA4CF) ||
      (c >= 0xAC00 && c <= 0xD7A3) || (c >= 0xF900 && c <= 0xFAFF) ||
      (c >= 0xFE30 && c <= 0xFE6F) || (c >= 0xFF00 && c <= 0xFF60) ||
      (c >= 0xFFE0 && c <= 0xFFE6) || (c >= 0x1F300 && c <= 0x1FAFF))) ? 2 : 1;
  }
  return w;
}

/* 按显示列裁剪，预算含结尾的省略号（2 列）。 */
function clipWidth(s, cols) {
  const str = String(s == null ? '' : s);
  if (dispWidth(str) <= cols) return str;
  let out = '', w = 0;
  for (const ch of str) {
    const cw = dispWidth(ch);
    if (w + cw > cols - 2) break;
    out += ch; w += cw;
  }
  return out + '…';
}

/* R02 的完整说明约 140 字，逐条打印会把同一段话重复 N 遍（500 条坏条 = 36 KB）。
   单条只留「是哪一类格式问题」，通用改法由 R02_HINT 在末尾说一次（三审 L5）。
   完整原文与完整说明都还在 --json 里。 */
function r02Short(code, note) {
  const s = String(note || '');
  /* 按「原因码」查表，不再拿正则从中文句子里反解（四审 M-01）。
     反解的坏处是新增一类原因却没配正则时，会掉进兜底去说另一件事的修法：
     结束时间早于开始时间曾被提示成「毫秒位数写错」，照着改只会越改越乱。
     原因码由 core 的解析层给出，这里是纯映射；未配短句的新码退回 note 第一句，
     宁可直接引用原话，也不猜一个可能错的方向。 */
  switch (code) {
    case 'TC_ORDER':
      return '结束时间不晚于开始时间（起止写反了，或时长为 0）。';
    case 'ASS_COLS': {
      const m = s.match(/声明 (\d+) 列，实际 (\d+) 列/);
      const t = s.match(/Text 是第 (\d+) 列/);
      return (m ? 'Dialogue 只有 ' + m[2] + ' 列，与 [Events] 声明的 ' + m[1] + ' 列不一致'
        : 'Dialogue 列数与 [Events] 的 Format 行不一致') +
        (t ? '（Text 在第 ' + t[1] + ' 列，读不到）' : '') + '。';
    }
    case 'ASS_NO_FORMAT': {
      const m = s.match(/需要 (\d+) 列，实际 (\d+) 列/);
      return m ? 'Dialogue 只有 ' + m[2] + ' 列；文件没有 Format 行，按默认顺序需要 ' + m[1] + ' 列。'
        : '文件没有 Format 行；Dialogue 列数按默认 10 列判定。';
    }
    case 'ASS_TEXT_NOT_LAST': {
      const m = s.match(/Text 放在第 (\d+) 列（共 (\d+) 列）/);
      return m ? 'Format 把 Text 放在第 ' + m[1] + ' 列（共 ' + m[2] + ' 列）；Text 必须是最后一列。'
        : 'Format 的 Text 不在最后一列。';
    }
    case 'TC_PARSE':
    case undefined:
    case '':
      return '时间码无法解析（该行不符合 时:分:秒,毫秒 的写法）。';
    default:
      return clipWidth(s.split('。')[0] + '。', 90);
  }
}

const R02_HINT = {
  tc: [
    'R02 改法：时间码写作 00:00:01,500 --> 00:00:03,500',
    '  时:分:秒,毫秒；毫秒 1–3 位，分与秒不超过 59，时间码行内不能有其它字符。'
  ],
  order: 'R02 改法：结束时间必须晚于开始时间；时长为 0 或负数的条目也算错。',
  cols: '  ASS 的 Dialogue 列数要与 [Events] 段的 Format 行一致；没有 Format 行时按默认 10 列。\n  若是导出工具省略了尾部空列，把逗号补齐到 Text 之前即可。',
  textCol: '  ASS 的 Format 行必须把 Text 放在最后一列，否则正文与后续列无法分界。'
};

/* 只讲这次真踩到的那几类：时间码坏的人不需要读 ASS 列定义，`Text` 非末列的人
   也不需要被告知「毫秒可以写两位」（四审 L-09 的同一条原则：别让人对着错的方向修）。 */
function r02Hint(codes) {
  const set = {};
  (codes || []).forEach(c => { set[c || 'TC_PARSE'] = true; });
  const out = [];
  if (set.TC_PARSE) out.push(R02_HINT.tc[0], R02_HINT.tc[1]);
  if (set.TC_ORDER) out.push(R02_HINT.order);
  if (set.ASS_COLS || set.ASS_NO_FORMAT) out.push(R02_HINT.cols);
  if (set.ASS_TEXT_NOT_LAST) out.push(R02_HINT.textCol);
  return out;
}

/* 终端最多列多少条。默认 200；--max-issues 0 表示不限（三审 L4）。 */
function issueLimit(opt) {
  return opt.maxIssues === undefined ? 200 : opt.maxIssues;
}

/* ------------------------------------------------------------------ check */

/* 统一的「文件是否通过结构校验」判据。
   - 整份读不出 / 解析失败 → false；
   - 能解析但含条目级坏时间码 / ASS 字段错误 → false（退出码 2）；
   - 内容硬错误 → true（退出码 1 是质量问题，不是文件不可读）。
   这样 --json 的 ok / error 与退出码 2 一一对应，CI 不需要再按三种形状分支。 */
function errorOfResult(r) {
  if (!r || !r.ok) {
    return { code: (r && r.errorCode) || 'E_PARSE', message: (r && r.error) || '解析失败' };
  }
  const n = r.summary ? (r.summary.formatErrors || 0) : 0;
  if (n > 0) {
    return { code: 'E_FORMAT', message: '文件含 ' + n + ' 处格式错误，详见 issues[] 中的 R02' };
  }
  return null;
}

function check(o) {
  const targets = o._.slice(1);
  if (!targets.length) fail('缺少字幕路径，见 --help');

  const opt = resolveOptions(o);
  opt.termsList = loadTerms(opt.terms);

  const exp = expandTargets(targets, opt);
  if (exp.errors.length) {
    if (!exp.files.length) fail(exp.errors.join('\n'));   /* 走 fail()，--json 时也能出结构化错误 */
    /* 部分路径不存在时旧实现只写 stderr：CI 关掉 stderr 就拿到一份「看似完整」的报告，
       退出码还只由成功文件决定（六审 C1）。错误信息必须进 JSON，退出码必须是 2。
       注意只在这里记录，payload 里输出一次；提前 write 会和正常 payload 拼成两份 JSON。 */
    exp.errors.forEach(e => process.stderr.write('LocaGate: ' + e + '\n'));
  }
  const files = exp.files;
  /* 八审 M-04：目录/glob/多路径始终是 batch，即使只展开出一个文件；
     exp.batch 由 expandTargets 按输入形态记录，不再用 files.length > 1 猜测。 */
  const batch = exp.batch || files.length > 1;

  /* 批量 + 单一 --source 会把同一份源文套到每个文件上，R11/R12 结论建立在错误配对，
     而用户完全看不出来（独立审查 2026-11-27 M-03）。宁可报错也不给错结论。
     注意：这里按「实际文件数」而不是 batch 形状判断——目录/glob 只展开出 1 个文件时，
     单个 --source 与它是一对一，配对没有失真；批量 JSON 形状仍由 batch 决定。 */
  if (files.length > 1 && opt.source) {
    fail('批量检查（' + files.length + ' 个文件）不能配单个 --source：' +
      '所有文件都会与 ' + path.basename(opt.source) + ' 配对，术语与漏译结论会失真。' +
      '请逐个文件跑，或去掉 --source');
  }

  /* --source 必须在进入文件循环前存在性校验。旧实现先读目标、后读源文，
     source 的 ENOENT 被 per-file catch 归到目标文件，stderr 变成
     「clean.en.srt 解析失败：... missing.srt」，用户会去修目标文件（E-02）。 */
  if (opt.source) {
    const sourceAbs = path.resolve(opt.source);
    let st;
    try { st = fs.statSync(sourceAbs); }
    catch (e) { fail('源文字幕不存在或不可读：' + sourceAbs, 'E_SOURCE'); }
    if (!st.isFile()) fail('源文字幕不是文件：' + sourceAbs, 'E_SOURCE');
  }

  const results = [];
  files.forEach(f => {
    try {
      const r = analyzeFile(f, opt);
      results.push({ ok: true, file: r.summary.file, path: r.summary.path,
        summary: r.summary, issues: r.issues, spec: r.spec, specId: r.specId, specFallback: r.specFallback });
    } catch (e) {
      results.push({
        ok: false, file: path.basename(f), path: f,
        error: e.message, errorCode: e.code || 'E_PARSE',
        /* 源文错误不要把标题写成目标文件；终端与 JSON 都按这个 subject 展示。 */
        errorFile: e.code === 'E_SOURCE' && opt.source ? path.basename(opt.source) : path.basename(f),
        summary: null, issues: []
      });
    }
  });

  /* 七审 M-01：把所有出口原本各读各的 opt.spec / opt.specId / opt.specFallback 换成
     一份「effective spec」——由实际分析结果回填。文件名自动切档、批量中英混排都必须
     让「报告说的」与「规则用的」是同一个档位。混排时顶层记 mixed、逐文件在 files[] 里
     保留各自的 specId，终端头明确写「按文件名识别」。 */
  const okResults = results.filter(r => r.ok);
  const specIds = okResults.map(r => r.specId);
  const uniqSpecIds = specIds.filter((x, i) => specIds.indexOf(x) === i);
  const effSpecId = uniqSpecIds.length === 0 ? opt.specId
    : (uniqSpecIds.length === 1 ? uniqSpecIds[0] : 'mixed');
  const effMixed = uniqSpecIds.length > 1;
  /* 档位对象：单档时用该档的完整对象（含 maxChar 等，供 specLine 打印）；混排时没有
     单一档位，头部改成分档说明，不再打印某一档的具体字数。 */
  const effSpec = uniqSpecIds.length === 1 ? okResults[0].spec : opt.spec;
  const effSpecName = effMixed ? '按文件名识别（中/英分档）' : (uniqSpecIds.length === 1 ? okResults[0].summary.spec : opt.spec.name);
  /* 回落来源有两条：①--lang ZH 在 resolveOptions 里就切了档（此时 opt.specFallback 为
     真、文件级 specFallbackUsed 为假）；②文件名自动识别在 analyzeFile 里切档（反之）。
     两条都要算，否则改一条就把另一条的 specFallback 弄丢（我本轮先踩了这个坑）。 */
  const effFallback = effMixed || okResults.some(r => r.specFallback) ||
    (uniqSpecIds.length === 1 && uniqSpecIds[0] === opt.specId && opt.specFallback);

  const broken = results.filter(r => !r.ok);
  /* 条目级格式错误的文件也要进 failedFiles：退出码是 2，清单却是空数组，
     CI 拿到码却不知道修哪个文件（复审 2026-11-27 M4）。failedFiles 与退出码 2 一一对应，
     brokenFiles 单独保留「整份解不出来」这一层，方便区分两种修法。
     三个字段一律是「文件名数组」：同类字段一个数字一个数组，CI 按 `X.includes()` 写
     就会 TypeError（复审 2026-11-27 M-01 实测）。要计数就用 `.length`。 */
  const fmtBad = results.filter(r => r.ok && r.summary && (r.summary.formatErrors || 0) > 0);
  /* 1.1.0 已发布字段 failed：语义是「导致退出码 2 的失败文件数」，周下载 1200+ 的
     既有 CI 直接读它，patch 版不能静默移除（读到的 undefined 在 `> 0` 里是 false，
     坏文件被当成功）。1.1.x 保留为 deprecated 别名，值 = failedFiles.length（只增不漏：
     条目级坏条文件也应计入），2.0 再移除。
     为什么不取 brokenCount：1.1.1 把「整份解不出」细化成了「条目级坏条」，brokenCount
     的覆盖范围比 1.1.0 的 failed 窄（同一坏时间码样本 1.1.0 failed=1 / 1.1.1
     brokenCount=0）；拿它当别名会让字段还在、值却悄悄变小，老 CI 把坏文件当成功，
     比删除更糟。用户口径以「失败文件数」为准，故取 failedFiles.length。 */
  const failedFiles = results
    .filter(r => !r.ok || (r.summary && (r.summary.formatErrors || 0) > 0))
    .map(r => r.file);
  const totals = {
    files: results.length,
    failed: failedFiles.length,
    brokenCount: broken.length,
    failedFiles: failedFiles,
    brokenFiles: broken.map(r => r.file),
    formatErrorFiles: fmtBad.map(r => r.file),
    cues: results.reduce((n, r) => n + (r.summary ? r.summary.cues : 0), 0),
    hard: results.reduce((n, r) => n + (r.summary ? r.summary.hard : 0), 0),
    soft: results.reduce((n, r) => n + (r.summary ? r.summary.soft : 0), 0),
    hardFiles: results.filter(r => r.summary && r.summary.hard > 0).map(r => r.file),
    formatErrors: results.reduce((n, r) => n + (r.summary ? (r.summary.formatErrors || 0) : 0), 0)
  };

  if (o.json) {
    /* 批量结构必须与单文件对齐：每个文件都要能看出「过没过、为什么没过」。
       旧实现 issues[] 只有 file / path / issues，整季批跑时只知道「有 1 个文件失败」，
       不知道是哪个、什么原因（复审 2026-11-27 M2-04）。 */
    /* 路径错误进同一份 payload：stdout 始终只有一份 JSON，CI 不用处理拼接。 */
    const pathErr = exp.errors.length ? {
      ok: false, error: { code: 'E_PATH', message: exp.errors.join('\n') }, skipped: exp.errors
    } : {};
    const resultErrs = results.map(errorOfResult);
    const firstResultErr = resultErrs.find(Boolean);
    const batchError = pathErr.error || (firstResultErr ? {
      code: 'E_BATCH',
      message: totals.failed + ' 个文件未通过（解析失败或含格式坏条）；' +
        '首个：' + ((results[resultErrs.indexOf(firstResultErr)] || {}).errorFile ||
          (results[resultErrs.indexOf(firstResultErr)] || {}).file) +
        '；逐文件原因见 files[].error / issues[].error'
    } : undefined);
    const payload = batch
      ? Object.assign({
          tool: 'LocaGate CLI', version: C.VERSION, mode: 'batch', spec: effSpecName,
          specId: effSpecId, specFallback: effFallback,
          ok: !(pathErr.ok === false || !!firstResultErr),
          files: results.map((r, i) => {
            const err = resultErrs[i];
            return r.ok
              ? Object.assign({ ok: !err, error: err || null }, r.summary, err ? { error: err } : {})
              : { ok: false, file: r.file, path: r.path, errorFile: r.errorFile || undefined,
                  error: err, summary: null, issues: [] };
          }),
          /* 批量的 issues[] 是「每文件一份汇总」，问题在内层 .issues；单文件则是扁平问题表。
             旧版 README 只描述了后者，CI 写 report.issues.filter(i => i.rule) 在批量下恒为空。
             额外给一个扁平的 allIssues 字段，两种模式都能按同一套判据消费（六审 C3）。 */
          issues: results.map((r, i) => {
            const err = resultErrs[i];
            return {
              file: r.file, path: r.path, ok: !err, error: err || null,
              errorFile: r.errorFile || undefined,
              cues: r.summary ? r.summary.cues : 0,
              hard: r.summary ? r.summary.hard : 0,
              soft: r.summary ? r.summary.soft : 0,
              passRate: r.summary ? r.summary.passRate : null,
              formatErrors: r.summary ? (r.summary.formatErrors || 0) : 0,
              issues: r.issues
            };
          }),
          allIssues: results.reduce((acc, r) => acc.concat(
            (r.issues || []).map(x => Object.assign({ file: r.file, path: r.path }, x))), []),
          totals: totals,
          error: batchError || null
        }, pathErr.ok === false ? { skipped: pathErr.skipped } : {})
      : Object.assign({
          tool: 'LocaGate CLI', version: C.VERSION, ok: !(!!resultErrs[0] || pathErr.ok === false),
          summary: results[0].summary,
          specId: effSpecId, specFallback: effFallback,
          error: resultErrs[0] || pathErr.error || null,
          errorFile: results[0].errorFile || undefined,
          issues: results[0].issues
        }, pathErr.ok === false ? { skipped: pathErr.skipped } : {});
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  } else if (!batch) {
    const r = results[0];
    if (!r.ok) {
      process.stderr.write('LocaGate: ' + (r.errorFile || r.file) + ' 解析失败：' + r.error + '\n');
      process.exit(2);
    }
    const s = r.summary;
    const head = [
      'LocaGate CLI ' + C.VERSION,
      /* 用 s.spec / r.spec 而非 opt.spec：文件名自动切档后，头部 38 字、规则按 20 字
         的「同屏两套规范」就是这里读全局档位造成的（七审 M-01）。 */
      '文件 ' + s.file + ' · ' + s.spec + ' · ' + s.lang + policyLine(opt),
      specLine(r.spec),
      '结果 ' + s.cues + ' 条字幕 · 硬错误 ' + s.hard + ' · 存疑 ' + s.soft + ' · 字幕通过率 ' + s.passRate + '%' +
        /* L-03：--ignore R02 后内容硬错误 0、通过率 100%，但格式坏条仍让退出码是 2。
           同屏写清这个因果，避免「100% 却失败」被当成 bug。 */
        (s.formatErrors ? ' · 时间码/字段坏条 ' + s.formatErrors + '（文件级不合格 → 退出 2，--ignore 不放行）' : ''),
      ''
    ];
    process.stdout.write(head.join('\n'));
    if (!r.issues.length) {
      process.stdout.write('未发现问题。\n');
    } else {
      const limit = issueLimit(opt);
      const shown = limit > 0 ? r.issues.slice(0, limit) : r.issues;
      shown.forEach(x => {
        process.stdout.write('[' + (x.level === 'hard' ? '硬' : '存') + '] ' + x.rule +
          ' #' + x.cue + ' ' + clip(x.tc, 40) + ' ' +
          (x.rule === 'R02' ? r02Short(x.code, x.note) : clipWidth(x.note, 90)) + '\n');
      });
      if (limit > 0 && r.issues.length > limit) {
        process.stdout.write('… 另有 ' + (r.issues.length - limit) +
          ' 条，用 --max-issues 0 或 --json 获取完整结果\n');
      }
      /* 同一段改法只说一次，避免逐条重复；只在确实有 R02 时出现。 */
      const hint = r02Hint(r.issues.filter(x => x.rule === 'R02').map(x => x.code));
      if (hint.length) process.stdout.write('\n' + hint.join('\n') + '\n');
    }
  } else {
    const lines = [
      'LocaGate CLI ' + C.VERSION,
      '批量 ' + totals.files + ' 个文件 · ' + effSpecName + policyLine(opt),
      /* 混排时不再打印某一档的字数（否则又出现「报告 38、中文按 20」），改为列出
         实际用到的档位；逐行在下面标 specId。单一档位照旧打印完整规范。 */
      effMixed
        ? '规范 按文件名识别分档：' + uniqSpecIds.join(' / ')
        : specLine(effSpec),
      ''
    ];
    const width = Math.min(34, Math.max(...results.map(r => dispWidth(r.file)), 8));
    results.forEach(r => {
      if (!r.ok) {
        lines.push('✘ ' + padDisplay(r.errorFile || r.file, width) + '  解析失败：' + r.error);
        return;
      }
      const s = r.summary;
      const flag = s.hard > 0 ? '✘' : '✔';
      lines.push(flag + ' ' + padDisplay(s.file, width) + '  硬 ' + String(s.hard).padStart(3) +
        '  存 ' + String(s.soft).padStart(3) + '  通过率 ' + String(s.passRate).padStart(5) + '%  ' +
        s.cues + ' 条' + (effMixed ? '  [' + s.specId + ']' : ''));
    });
    lines.push('');
    lines.push('合计 字幕 ' + totals.cues + ' 条 · 硬错误 ' + totals.hard + ' · 存疑 ' + totals.soft +
      ' · 有硬错误文件 ' + totals.hardFiles.length + '/' + results.length +
        (totals.brokenCount ? ' · 解析失败 ' + totals.brokenCount : '') +
        (totals.formatErrorFiles.length ? ' · 格式问题文件 ' + totals.formatErrorFiles.length : '') +
        (totals.formatErrors ? ' · 时间码/字段坏条 ' + totals.formatErrors : ''));
    process.stdout.write(lines.join('\n') + '\n');

    /* 批量模式以前只有汇总表，--max-issues 在这里完全不起作用，文档也没说；
       整季批跑的人只能看到「某个文件 47 个硬错误」，不知道是哪条（复审 2026-11-27 r5）。
       现在按 --max-issues 列明细，跨文件共享同一个上限。

       两条口径与单文件对齐（五审 L-03）：
       ① 字段顺序统一为「规则号 → 条号 → 文件名 → 时间码 → 说明」——单文件是这条链的
          子集（没有文件名），批量的旧顺序把时间码放在条号前面，同一份报告两种读法；
       ② 同一文件、同一规则、同一句说明只占一行（标 ×N）。一季 18 条同因错误全打出来，
          真正不同的问题被挤到截断线之外。 */
    const all = [];
    results.forEach(r => {
      /* 必须带完整 path：分组键用它区分不同目录的同名文件（六审 C2）。 */
      (r.issues || []).forEach(x => all.push({ file: r.file, path: r.path, x: x }));
    });
    if (all.length) {
      const groups = [];
      const idx = {};
      all.forEach(it => {
      /* 分组键必须用完整路径：两个不同目录的同名 ep01.srt 曾经被合并成
         「同因 2 条」，还自称「同文件同因重复」（六审 C2）。 */
      const k = it.path + '\u0000' + it.x.rule + '\u0000' + it.x.note;
      if (idx[k]) { idx[k].n++; return; }
      idx[k] = { file: it.file, path: it.path, x: it.x, n: 1 };
        groups.push(idx[k]);
      });
      const limit = issueLimit(opt);
      const shown = limit > 0 ? groups.slice(0, limit) : groups;
      const dupNote = groups.length < all.length
        ? '，' + all.length + ' 条中 ' + (all.length - groups.length) + ' 条与同一文件同因重复，已合并' : '';
      process.stdout.write('\n问题明细' + (limit > 0 && groups.length > limit
        ? '（前 ' + limit + ' 组，共 ' + groups.length + ' 组' + dupNote + '）'
        : '（共 ' + groups.length + ' 组' + dupNote + '）') + '\n');
      shown.forEach(g => {
        const x = g.x;
        process.stdout.write('[' + (x.level === 'hard' ? '硬' : '存') + '] ' + x.rule +
          ' #' + x.cue + ' ' + g.file + ' ' + clip(x.tc, 40) + ' ' +
          (x.rule === 'R02' ? r02Short(x.code, x.note) : clipWidth(x.note, 90)) +
          (g.n > 1 ? '（同因 ' + g.n + ' 条）' : '') + '\n');
      });
      if (limit > 0 && groups.length > limit) {
        process.stdout.write('… 另有 ' + (groups.length - limit) +
          ' 组，用 --max-issues 0 或 --json 获取完整结果\n');
      }
      const hint = r02Hint(all.filter(it => it.x.rule === 'R02').map(it => it.x.code));
      if (hint.length) process.stdout.write('\n' + hint.join('\n') + '\n');
    }
  }

  /* 退出码必须与文档一致，含 --json 分支：格式/编码错误 = 2，硬错误 = 1，干净 = 0。
     旧实现在 JSON 分支把格式错误折叠成 1，CI 无法区分「文件坏了」与「字幕不合格」
     （独立审查 2026-11-27 H-03）。
     条目级格式错误（时间码不可解析、ASS 字段不足）同样算 2：它坏的是文件结构，
     不是译文质量，把两类问题混进同一个码会让 CI 找错责任方（复审 2026-11-27 M2-03）。
     统一口径写进 README 退出码表。 */
  /* 路径错误与格式错误同为 2：部分目标不存在时也要让 CI 失败，
     否则 typo 掉一个文件仍能拿到退出码 1/0，误以为整季都检查过了（六审 C1）。 */
  if (exp.errors.length || totals.brokenCount > 0 || totals.formatErrors > 0) process.exit(2);
  /* L-05：--allow-fail 只压「译文硬错误」这一个退出码，给 demo / CI 冒烟用；
     上面的格式/路径错误仍在它之前 return 2，不会被吞掉。 */
  process.exit(totals.hard > 0 && !allowFail ? 1 : 0);
}

/* ------------------------------------------------------------------ specs / glossary */

/* `demo` 的存在理由是 README 第一条命令。以前 README 写 `npx locagate-core check
   examples/demo.en.srt …`，示例路径是相对仓库根的；用户在普通项目里照抄，得到的是
   「术语表不存在：…\node_modules\locagate-core\examples\glossary.csv」，退出 2，
   第一反应是工具坏了（五审 M-04）。示例文件本来就在 npm 包里（files 含 examples/），
   所以让命令自己把路径解析到包内，不要求用户先 clone。 */
function demo(o) {
  const ex = path.join(__dirname, 'examples');
  const which = String(o._[1] || 'en').toLowerCase();
  const pivot = (f) => path.join(ex, f);
  const DEMOS = {
    en: { files: ['demo.en.srt'],
      opts: ['--source', pivot('demo.zh.srt'), '--spec', 'vertical', '--lang', 'EN',
        '--terms', pivot('glossary.csv')] },
    zh: { files: ['zh_demo.zh.srt'], opts: ['--spec', 'zh_vertical', '--lang', 'ZH'] },
    manju: { files: ['manju_demo.zh.srt'], opts: ['--spec', 'manju', '--lang', 'ZH'] }
  };
  const d = DEMOS[which];
  if (!d) {
    fail('没有叫「' + which + '」的示例。可用：en（英文字幕，默认） / zh（中文竖屏） / manju（漫剧）');
  }
  const need = d.files.concat(which === 'en' ? ['glossary.csv'] : []);
  const missing = need.filter(f => !fs.existsSync(path.join(ex, f)));
  if (missing.length) {
    fail('安装包里的示例文件缺失：' + missing.join(', ') +
      '\n（示例随 npm 包发布；若你用的是源码裁剪版，请从仓库取 examples/ 目录）');
  }
  /* check() 用 o._.slice(1) 取目标，所以这里第一个元素必须是命令位。
     示例路径一律用 __dirname 解析，绝不假设用户当前在哪。 */
  const argv = ['check'].concat(d.files.map(pivot), d.opts);
  if (o.json) argv.push('--json');
  if (o.allowFail) argv.push('--allow-fail');
  if (o.maxIssues != null) { argv.push('--max-issues', String(o.maxIssues)); }
  /* demo 重建 argv 时曾只透传 --json / --max-issues，--fps、--ignore 等
     全局选项被无声吞掉（六审 C7）。凡是 args() 认得的选项都要带上。 */
  if (o.fps != null) argv.push('--fps', String(o.fps));
  if (o.ignore && o.ignore.length) argv.push('--ignore', o.ignore.join(','));
  if (o.encoding) argv.push('--encoding', o.encoding);
  if (!o.json) {
    hint('这是包内自带的合成示例（' + which + '），用来确认工具能跑；换成你自己的文件时把路径写在 check 后面。示例本来就是有问题的稿子，退出码 1 是预期结果。');
  }
  check(args(argv));
}

function listSpecs() {
  /* --json 是全局选项：glossary / specs 成功时若只出纯文本，而失败时 fail() 出 JSON，
     CI 就得为同一命令写两套解析（六审 C4）。 */
  if (o.json || jsonMode) {
    const out = {};
    Object.keys(C.SPECS).forEach(k => {
      const sp = C.SPECS[k];
      out[k] = { name: sp.name, maxChar: sp.maxChar, maxLines: sp.maxLines, maxCPS: sp.maxCPS,
        minDur: sp.minDur, maxDur: sp.maxDur, minGap: sp.minGap, fps: sp.fps,
        minGapFrames: C.minGapFrames(sp), meta: sp.meta };
    });
    process.stdout.write(JSON.stringify({ tool: 'LocaGate CLI', version: C.VERSION, ok: true, error: null, specs: out }, null, 2) + '\n');
    process.exit(0);
  }
  process.stdout.write('LocaGate 规范档位\n\n');
  Object.keys(C.SPECS).forEach(k => {
    const s = C.SPECS[k];
    process.stdout.write(k.padEnd(14) + s.name + '\n' +
      '  ' + s.maxChar + ' 字符 / ' + s.maxLines + ' 行 / ' + s.maxCPS + ' cps / ' + s.fps + ' fps / 间隙 ≥' + C.minGapFrames(s) + ' 帧\n' +
      '  出处：' + s.meta.src + (s.meta.url ? '\n  ' + s.meta.url : '') +
      (s.meta.altUrl ? '\n  备用：' + s.meta.altUrl : '') + '\n\n');
  });
  process.exit(0);
}

function glossary(o) {
  const file = o._[1];
  if (!file) fail('缺少术语表路径，见 --help', 'E_TERMS');
  const list = loadTerms(file);
  const withBad = list.filter(t => t.bad && t.bad.length);
  if (jsonMode) {
    process.stdout.write(JSON.stringify({
      tool: 'LocaGate CLI', version: C.VERSION, ok: true, error: null,
      file: path.basename(path.resolve(file)), count: list.length, withBad: withBad.length,
      terms: list.map(t => ({ src: t.src || '', expect: t.expect, bad: t.bad || [] }))
    }, null, 2) + '\n');
    process.exit(0);
  }
  process.stdout.write('LocaGate 术语表\n\n');
  process.stdout.write('文件 ' + path.basename(path.resolve(file)) + ' · 条目 ' + list.length +
    ' 条 · 含禁用写法 ' + withBad.length + ' 条\n\n');
  list.slice(0, 50).forEach(t => {
    process.stdout.write('  ' + (t.src || '（不限源文）').padEnd(18) + '→ ' + t.expect +
      (t.bad.length ? '   禁用：' + t.bad.join(' / ') : '') + '\n');
  });
  if (list.length > 50) process.stdout.write('  … 另有 ' + (list.length - 50) + ' 条\n');
  const noSrc = list.filter(t => !t.src && !t.bad.length).length;
  if (noSrc) hint(noSrc + ' 条只有定名、没有源文也没禁用写法，源文对齐时无法触发，建议补「源文」列');
  process.stdout.write('\n');
  process.exit(0);
}

function rhythm(o) {
  const file = o._[1];
  if (!file) fail('缺少字幕路径，见 --help');
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) fail('文件不存在：' + abs, 'E_PATH');
  /* rhythm 以前用不带参数的 readTextSmart：--encoding 被静默忽略，
     非 UTF-8 文件照样解出替换字符、退出 0 给出一份统计（六审 C5）。
     与 check 同一套编码判据：显式编码生效，解不出来就退出 2。 */
  let info;
  try {
    info = readTextInfo(abs, { encoding: o.encoding || null, allowGb: true });
  } catch (e) { fail('读取文件失败：' + e.message, 'E_PARSE'); }
  if (info.broke) {
    fail('编码无法识别（' + info.replaced + ' 处替换字符）：' + abs +
      '。请用 --encoding 指定，如 --encoding gbk / windows-1252。', 'E_ENCODING');
  }
  let cues;
  try { cues = C.parseSubtitle(path.basename(abs), info.text); }
  catch (e) { fail('字幕解析失败：' + e.message, 'E_PARSE'); }
  const st = C.rhythmStats(cues);

  if (o.json) {
    process.stdout.write(JSON.stringify({ ok: true, error: null, file: path.basename(abs), stats: st }, null, 2) + '\n');
    process.exit(0);
  }

  const sec = ms => (ms / 1000).toFixed(2) + 's';
  process.stdout.write('LocaGate 节奏统计 ' + C.VERSION + '\n');
  process.stdout.write('文件 ' + path.basename(abs) + ' · ' + st.cues + ' 条 · 总时长 ' + sec(st.totalMs) + '\n\n');
  process.stdout.write('时长  平均 ' + sec(st.avgDurMs) + ' · 中位 ' + sec(st.medianDurMs) +
    ' · 范围 ' + sec(st.minDurMs) + ' ~ ' + sec(st.maxDurMs) +
    ' · 标准差 ' + sec(st.durStdDevMs) + '\n');
  process.stdout.write('短条  少于 0.5s：' + st.under500 + ' 条（' + (st.under500Ratio * 100).toFixed(1) +
    '%） · 超过 6s：' + st.over6000 + ' 条\n');
  process.stdout.write('间隙  ' + st.gaps.count + ' 处 · 平均 ' + sec(st.gaps.avgMs) +
    ' · 最短 ' + sec(st.gaps.minMs) + ' · 最长 ' + sec(st.gaps.maxMs) + '\n');
  process.stdout.write('连续  最长连续对白 ' + st.maxStreak + ' 条（相邻间隙 < 250ms）\n\n');
  process.stdout.write('边界  只统计字幕文件里可量化的时间指标。镜头切换、音画同步、配音错配需看画面或音轨，不在本命令范围内。\n');
  process.exit(0);
}

/* ------------------------------------------------------------------ 入口 */

const CMDS = ['check', 'specs', 'glossary', 'rhythm', 'demo'];

/* 命令名拼错时给出近似项。以前无论拼成什么都只吐一整屏帮助，
   用户得自己在一屏里找哪几行才是命令（复审 2026-11-27 r5）。 */
function nearestCmd(input) {
  const s = String(input || '').toLowerCase();
  if (!s) return [];
  const lev = (a, b) => {
    const dp = [];
    for (let i = 0; i <= a.length; i++) dp[i] = [i];
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
    }
    return dp[a.length][b.length];
  };
  return CMDS.filter(c => lev(s, c) <= 2 || c.indexOf(s) === 0);
}

const o = args(process.argv.slice(2));
if (o.version) { process.stdout.write(C.VERSION + '\n'); process.exit(0); }
if (o.help) { process.stdout.write(HELP + '\n'); process.exit(0); }
if (o.bad) fail('未知选项 ' + o.bad);
const cmd = o._[0];
/* 裸跑不能返回 0：CI 里写错成 `npx locagate-core` 会静默成功，检查等于没跑。 */
if (!cmd) fail('没有给出命令。可用命令：' + CMDS.join(' / ') + '；查看用法用 --help');
if (CMDS.indexOf(cmd) < 0) {
  const near = nearestCmd(cmd);
  fail('未知命令「' + cmd + '」' +
    (near.length ? '，是不是' + near.map(c => '「' + c + '」').join(' / ') + '？' : '') +
    '\n可用命令：' + CMDS.join(' / ') + '；查看用法用 --help');
}
if (cmd === 'specs') listSpecs();
else if (cmd === 'glossary') glossary(o);
else if (cmd === 'rhythm') rhythm(o);
else if (cmd === 'demo') demo(o);
else check(o);
