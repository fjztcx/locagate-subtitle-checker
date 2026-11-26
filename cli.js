#!/usr/bin/env node
/*!
 * LocaGate CLI —— 与浏览器/演示页共用 core/index.js，零运行时依赖。
 * 用法：
 *   node cli.js check <字幕文件> [--source 源语文件] [--spec netflix_en] [--fps 25] [--lang EN] [--json]
 *   node cli.js specs
 *   node cli.js --help
 * 退出码：0 无硬错误 / 1 有硬错误 / 2 参数或文件错误
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const C = require('./core/index.js');

const HELP = [
  'LocaGate CLI ' + C.VERSION + ' — 字幕本地化质检（与网页端同一套规则引擎）',
  '',
  '命令',
  '  check <文件>              检查 SRT / VTT / ASS / SSA',
  '  specs                     列出全部规范档位与出处',
  '',
  '选项',
  '  --source <文件>           源语字幕，用于术语 / 漏译 / 语义对照',
  '  --spec <档位ID>           默认 vertical，可用 specs 查看全部',
  '  --fps <帧率>              覆盖档位帧率：23.976 / 24 / 25 / 30',
  '  --lang <语种>             EN / ES / ID / ZH…，默认从文件名识别',
  '  --json                    输出结构化 JSON，便于接 CI',
  '',
  '退出码',
  '  0  无硬错误（可能有 soft 存疑）',
  '  1  存在硬错误',
  '  2  参数 / 文件 / 格式错误'
].join('\n');

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--spec') o.spec = argv[++i];
    else if (a === '--fps') o.fps = argv[++i];
    else if (a === '--lang') o.lang = argv[++i];
    else if (a === '--source') o.source = argv[++i];
    else if (a.indexOf('--') === 0) o.bad = a;
    else o._.push(a);
  }
  return o;
}

function fail(msg) {
  process.stderr.write('LocaGate: ' + msg + '\n');
  process.exit(2);
}

function check(o) {
  const file = o._[1];
  if (!file) fail('缺少字幕文件路径，见 --help');
  const abs = path.resolve(file);
  let text;
  try { text = fs.readFileSync(abs, 'utf8'); }
  catch (e) { fail('读不到文件：' + abs); }

  const meta = C.detectMeta(path.basename(abs));
  const specId = o.spec || 'vertical';
  if (!C.SPECS[specId]) fail('未知档位 ' + specId + '，可用：' + Object.keys(C.SPECS).join(', '));
  const spec = Object.assign({}, C.specOf(specId));
  if (o.fps) {
    const fps = +o.fps;
    if (!(fps > 0) || fps > 120) fail('帧率不合法：' + o.fps);
    spec.fps = fps;
    spec.minGap = Math.round(1000 * C.minGapFrames(spec) / fps);
  }
  const lang = (o.lang || meta.lang || 'EN').toUpperCase();

  let target, srcCues = null;
  try { target = C.parseSubtitle(path.basename(abs), text); }
  catch (e) { fail(e.message); }
  if (o.source) {
    try {
      const p = path.resolve(o.source);
      srcCues = C.parseSubtitle(path.basename(p), fs.readFileSync(p, 'utf8'));
    } catch (e) { fail('源语文件：' + e.message); }
  }
  const cues = C.pairCues(srcCues, target);

  const issues = [];
  cues.forEach((cue, i) => {
    C.semanticScan(cue, { lang: lang }).forEach(m => issues.push({
      cue: i + 1, tc: C.msToTC(cue.start), rule: 'S-' + m.type, level: 'soft',
      type: m.type, note: m.note, evidence: m.evidence
    }));
    C.lintCue(cue, { spec: spec, lang: lang, prev: i > 0 ? cues[i - 1] : null }).forEach(x => issues.push({
      cue: i + 1, tc: C.msToTC(cue.start), rule: x.rule, level: x.level,
      type: x.type, note: x.note, term: x.term, expect: x.expect
    }));
  });

  const hard = issues.filter(x => x.level === 'hard').length;
  const soft = issues.filter(x => x.level === 'soft').length;
  const badCues = new Set(issues.filter(x => x.level === 'hard').map(x => x.cue)).size;
  const summary = {
    file: path.basename(abs), lang: lang,
    spec: spec.name, fps: spec.fps, minGapFrames: C.minGapFrames(spec),
    cues: cues.length, hard: hard, soft: soft,
    hardCues: badCues,
    passRate: cues.length ? +(((cues.length - badCues) / cues.length) * 100).toFixed(1) : null
  };

  if (o.json) {
    process.stdout.write(JSON.stringify({ tool: 'LocaGate CLI', version: C.VERSION, summary: summary, issues: issues }, null, 2) + '\n');
  } else {
    process.stdout.write([
      'LocaGate CLI ' + C.VERSION,
      '文件 ' + summary.file + ' · ' + spec.name + ' · ' + lang,
      '规范 单行 ' + spec.maxChar + ' 字 / ' + spec.maxCPS + ' cps / ' + spec.maxLines + ' 行 / ' + spec.fps + ' fps · 间隙 ≥' + summary.minGapFrames + ' 帧',
      '结果 ' + cues.length + ' 条字幕 · 硬错误 ' + hard + ' · 存疑 ' + soft + ' · 字幕通过率 ' + summary.passRate + '%',
      ''
    ].join('\n'));
    if (!issues.length) process.stdout.write('未发现问题。\n');
    else issues.slice(0, 200).forEach(x => {
      process.stdout.write('[' + (x.level === 'hard' ? '硬' : '存') + '] ' + x.rule +
        ' #' + x.cue + ' ' + x.tc + ' ' + x.note + '\n');
    });
    if (issues.length > 200) process.stdout.write('… 另有 ' + (issues.length - 200) + ' 条，用 --json 获取完整结果\n');
  }
  process.exit(hard ? 1 : 0);
}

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

const o = args(process.argv.slice(2));
if (o.help) { process.stdout.write(HELP + '\n'); process.exit(0); }
if (o.bad) fail('未知选项 ' + o.bad);
const cmd = o._[0];
if (cmd === 'specs') listSpecs();
else if (cmd === 'check') check(o);
else { process.stdout.write(HELP + '\n'); process.exit(cmd ? 2 : 0); }
