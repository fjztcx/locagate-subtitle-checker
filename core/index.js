/*!
 * LocaGate Core —— 纯逻辑层：字幕解析 / 规则校验 / 一致性校验 / 统计口径。
 * 不依赖 DOM，可在 Node 下直接单测；后续迁到服务端时整份搬走即可。
 * 版本号唯一来源是 package.json，此处不再硬编码，避免三处手改不同步。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.LocaCore = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function readVersion() {
    if (typeof require === 'function') {
      try { return require('../package.json').version; } catch (e) { /* 浏览器或非 npm 场景 */ }
    }
    return '0.0.0';
  }
  const VERSION = readVersion();

  /* ============================================================
     一、规范档位
     前 4 档来自平台公开规范，逐条标注出处，可直接对客交付；
     后 3 档标注「自定义」，是行业惯例值，交付前须按目标平台校准。
     ============================================================ */
  const NETFLIX_EN = {
    src: 'Netflix Partner Help · English (USA) Timed Text Style Guide',
    url: 'https://partnerhelp.netflixstudios.com/hc/en-us/articles/217350977-English-USA-Timed-Text-Style-Guide',
    official: true,
    note: '42 字符/行（含空格与标点）、最多 2 行、成人 20 CPS / 儿童 17 CPS、单条 5/6 秒至 7 秒、条间至少 2 帧。'
  };
  const BBC = {
    src: 'BBC Subtitle Guidelines v1.2.5（2026-03）',
    url: 'https://www.bbc.co.uk/accessibility/forproducts/guides/subtitles/',
    official: true,
    note: '广播 Teletext 37 字符/行、横屏最多 2 行（竖屏 9:16 允许 3 行）、160–180 词/分（约 0.33–0.375 秒/词）。BBC 按词/分计，此处的 CPS 是由 180 词/分折算的等效值。'
  };
  const CUSTOM = {
    src: '行业惯例值（非平台官方标准）',
    url: '',
    official: false,
    note: '平台未公开字幕验收数字，这组值按「Netflix 非英语 17 CPS」收严后折算，仅作自检用；正式交付前请向平台索取《字幕交付规范》后改写。'
  };

  const SPECS = {
    netflix_en: {
      id: 'netflix_en', name: 'Netflix 英语 · 成人',
      maxChar: 42, maxLines: 2, maxCPS: 20, minDur: 833, maxDur: 7000, minGap: 83,
      fps: 24, minGapFrames: 2,
      meta: NETFLIX_EN
    },
    netflix_kids: {
      id: 'netflix_kids', name: 'Netflix 英语 · 儿童',
      maxChar: 42, maxLines: 2, maxCPS: 17, minDur: 833, maxDur: 7000, minGap: 83,
      fps: 24, minGapFrames: 2,
      meta: NETFLIX_EN
    },
    bbc: {
      id: 'bbc', name: 'BBC 广播 / 在线',
      maxChar: 37, maxLines: 2, maxCPS: 17, minDur: 800, maxDur: 7000, minGap: 120,
      fps: 25, minGapFrames: 3,
      meta: BBC
    },
    bbc_vertical: {
      id: 'bbc_vertical', name: 'BBC 竖屏 · 3 行',
      maxChar: 37, maxLines: 3, maxCPS: 17, minDur: 800, maxDur: 7000, minGap: 120,
      fps: 25, minGapFrames: 3,
      meta: BBC
    },
    vertical: {
      id: 'vertical', name: '竖屏短剧（行业惯例）',
      maxChar: 38, maxLines: 2, maxCPS: 17, minDur: 700, maxDur: 6000, minGap: 80,
      fps: 25, minGapFrames: 2,
      meta: CUSTOM
    },
    shorts: {
      id: 'shorts', name: '竖屏短视频（行业惯例）',
      maxChar: 32, maxLines: 2, maxCPS: 16, minDur: 700, maxDur: 5000, minGap: 80,
      fps: 25, minGapFrames: 2,
      meta: CUSTOM
    },
    horizontal: {
      id: 'horizontal', name: '横屏长视频（行业惯例）',
      maxChar: 42, maxLines: 2, maxCPS: 18, minDur: 800, maxDur: 7000, minGap: 80,
      fps: 25, minGapFrames: 2,
      meta: CUSTOM
    }
  };
  const FPS_CHOICES = [
    { v: 23.976, n: '23.976 fps（电影）' }, { v: 24, n: '24 fps' },
    { v: 25, n: '25 fps（PAL）' }, { v: 30, n: '30 fps' }
  ];
  function specOf(id) { return SPECS[id] || SPECS.vertical; }

  /* 帧换算：把毫秒对齐到源片帧号，帧率由档位或项目覆盖 */
  function fpsOf(spec) { return (spec && spec.fps) || 25; }
  function frameOf(ms, fps) { return Math.round((Number(ms) || 0) / 1000 * fpsOf({ fps: fps })); }
  function framesBetween(gapMs, fps) { return (Number(gapMs) || 0) / 1000 * fpsOf({ fps: fps }); }
  function minGapFrames(spec) {
    if (!spec) return 2;
    if (spec.minGapFrames) return spec.minGapFrames;
    return Math.max(1, Math.round(spec.minGap / 1000 * fpsOf(spec)));
  }

  /* 各目标语相对中文的常规长度倍数（用于粗估漏译，只出 soft 提示） */
  const LANG_RATIO = {
    EN: 2.0, ES: 2.2, PT: 2.2, FR: 2.2, DE: 2.1, IT: 2.1,
    ID: 1.9, MS: 1.9, VI: 1.7, TH: 1.5, AR: 1.5, JA: 1.15, KO: 1.2, ZH: 1.0
  };

  /* ============================================================
     二、时间码与基础换算
     ============================================================ */
  const pad = (n, w) => String(n).padStart(w || 2, '0');

  function tcToMs(str) {
    const s = String(str == null ? '' : str).trim().replace(',', '.');
    const m = s.match(/^(?:(\d+):)?(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?$/);
    if (!m) return NaN;
    const h = m[1] !== undefined ? +m[1] : 0;
    const mi = +m[2], se = +m[3];
    let frac = 0;
    if (m[4] !== undefined) frac = m[4].length === 1 ? +m[4] * 100 : m[4].length === 2 ? +m[4] * 10 : +m[4];
    return ((h * 3600 + mi * 60 + se) * 1000) + frac;
  }

  function msToTC(ms, dot) {
    const v = Math.max(0, Math.round(ms || 0));
    const h = Math.floor(v / 3600000), mi = Math.floor(v % 3600000 / 60000),
          se = Math.floor(v % 60000 / 1000), fr = v % 1000;
    return `${pad(h)}:${pad(mi)}:${pad(se)}${dot ? '.' : ','}${pad(fr, 3)}`;
  }

  const charLen = s => Array.from(String(s == null ? '' : s).replace(/\n/g, '')).length;
  function cps(text, durMs) {
    if (!(durMs > 0)) return 0;
    return charLen(text) / (durMs / 1000);
  }

  function stripTags(s) {
    return String(s || '')
      .replace(/<\/?[^>]+>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/\r/g, '')
      .trim();
  }

  /* ============================================================
     三、字幕解析
     ============================================================ */
  function parseSRT(text) {
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = src.split(/\n{2,}/);
    const out = [];
    blocks.forEach(b => {
      const lines = b.split('\n').filter(l => l.trim() !== '');
      if (!lines.length) return;
      let idx = 0, num = null;
      if (/^\d+$/.test(lines[0].trim())) { num = +lines[0].trim(); idx = 1; }
      const tl = (lines[idx] || '').match(/(\d+:\d{1,2}:\d{1,2}[.,]\d{1,3})\s*-->\s*(\d+:\d{1,2}:\d{1,2}[.,]\d{1,3})/);
      if (!tl) return;
      out.push({ index: num || out.length + 1, start: tcToMs(tl[1]), end: tcToMs(tl[2]), text: stripTags(lines.slice(idx + 1).join('\n')) });
    });
    return out;
  }

  function parseVTT(text) {
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = src.split(/\n{2,}/);
    const out = [];
    blocks.forEach(b => {
      const lines = b.split('\n').filter(l => l.trim() !== '');
      if (!lines.length || /^WEBVTT/i.test(lines[0]) && lines.length === 1) return;
      const ti = lines.findIndex(l => l.includes('-->'));
      if (ti < 0) return;
      const tl = lines[ti].match(/(\d{1,3}:\d{1,2}:\d{1,2}[.,]\d{1,3}|\d{1,2}:\d{1,2}[.,]\d{1,3})\s*-->\s*(\d{1,3}:\d{1,2}:\d{1,2}[.,]\d{1,3}|\d{1,2}:\d{1,2}[.,]\d{1,3})/);
      if (!tl) return;
      out.push({ index: out.length + 1, start: tcToMs(tl[1]), end: tcToMs(tl[2]), text: stripTags(lines.slice(ti + 1).join('\n')) });
    });
    return out;
  }

  function parseASS(text) {
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const out = [];
    src.split('\n').forEach(line => {
      const m = line.match(/^\s*Dialogue:\s*(.*)$/i);
      if (!m) return;
      const parts = m[1].split(',');
      if (parts.length < 10) return;
      const start = tcToMs(parts[1].trim()), end = tcToMs(parts[2].trim());
      const body = parts.slice(9).join(',').replace(/\\N/gi, '\n').replace(/\\n/gi, '\n');
      out.push({ index: out.length + 1, start, end, text: stripTags(body) });
    });
    return out;
  }

  function parseSubtitle(name, text) {
    const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1];
    const e = (ext || '').toLowerCase();
    let cues;
    if (e === 'srt') cues = parseSRT(text);
    else if (e === 'vtt') cues = parseVTT(text);
    else if (e === 'ass' || e === 'ssa') cues = parseASS(text);
    else {
      // 未知扩展名：按内容猜
      const t = String(text || '');
      if (/^\s*\[Script Info\]/im.test(t) || /^\s*Dialogue:/im.test(t)) cues = parseASS(t);
      else if (/^WEBVTT/m.test(t)) cues = parseVTT(t);
      else cues = parseSRT(t);
    }
    cues = cues.filter(c => isFinite(c.start) && isFinite(c.end));
    if (!cues.length) throw new Error('未解析到任何字幕条目，请确认文件格式（SRT / VTT / ASS）');
    cues.sort((a, b) => a.start - b.start);
    return cues;
  }

  /* ============================================================
     四、文件名元信息识别
     ============================================================ */
  const LANG_TOKENS = {
    EN: ['en', 'eng', 'english'], ES: ['es', 'spa', 'spanish'], PT: ['pt', 'por', 'portuguese', 'ptbr'],
    ID: ['id', 'ind', 'indonesian'], TH: ['th', 'tha', 'thai'], VI: ['vi', 'vie', 'vietnamese'],
    AR: ['ar', 'ara', 'arabic'], JA: ['ja', 'jp', 'jpn', 'japanese'], KO: ['ko', 'kr', 'kor', 'korean'],
    FR: ['fr', 'fra', 'fre', 'french'], DE: ['de', 'deu', 'ger', 'german'],
    MS: ['ms', 'msa', 'malay'], ZH: ['zh', 'cn', 'chi', 'chinese', 'chs', 'cht']
  };

  function detectMeta(name) {
    const raw = String(name || '');
    const base = raw.replace(/\.[a-z0-9]+$/i, '');
    let ep = '';
    let m = base.match(/[Ss](\d{1,2})[\s._-]?[Ee][Pp]?(\d{1,3})/);
    if (m) ep = 'E' + pad(+m[2], 2);
    if (!ep) { m = base.match(/(?:^|[\s._-])(?:EP?|Episode)[\s._-]?(\d{1,3})(?=$|[\s._-])/i); if (m) ep = 'E' + pad(+m[1], 2); }
    if (!ep) { m = base.match(/第\s*(\d{1,3})\s*集/); if (m) ep = 'E' + pad(+m[1], 2); }
    if (!ep) { m = base.match(/(?:^|[\s._-])(\d{1,2})(?=$|[\s._-])/); if (m && +m[1] > 0 && +m[1] < 200) ep = 'E' + pad(+m[1], 2); }

    const tokens = base.split(/[^A-Za-z]+/).filter(Boolean);
    let lang = '';
    for (const t of tokens) {
      const low = t.toLowerCase();
      for (const k in LANG_TOKENS) {
        if (LANG_TOKENS[k].indexOf(low) >= 0) { lang = k; break; }
      }
      if (lang) break;
    }
    // 中文文件名常常以「中字」标记源文
    let role = 'tgt';
    if (/(^|[^a-z])(src|source|zh|cn|chs|中文|源文|原片)([^a-z]|$)/i.test(base)) role = 'src';
    return { ep, lang, role };
  }

  /* ============================================================
     五、规则引擎
     硬规则 = 确定性，可机器判定，不依赖模型；
     模型层（文化崩塌 / 推理断裂 / 情绪漂移 / 配音错配）只出 soft 存疑，绝不直接判定。
     ============================================================ */
  const RULES = {
    R01: { type: '漏译', level: 'hard', name: '空译文' },
    R02: { type: '时间轴错误', level: 'hard', name: '起止时间异常' },
    R03: { type: '时间轴错误', level: 'hard', name: '时长超上限' },
    R04: { type: '时间轴错误', level: 'hard', name: '与上一条重叠' },
    R05: { type: '时间轴错误', level: 'hard', name: '条间帧间隙不足' },
    R06: { type: '字幕格式', level: 'hard', name: '行数超限' },
    R07: { type: '字幕格式', level: 'hard', name: '单行字数超限' },
    R08: { type: '时间轴错误', level: 'hard', name: '阅读速度超限' },
    R09: { type: '字幕格式', level: 'hard', name: '残留中文标点或汉字' },
    R10: { type: '字幕格式', level: 'soft', name: '行首未大写' },
    R11: { type: '术语漂移', level: 'hard', name: '未采用定名' },
    R12: { type: '漏译', level: 'soft', name: '疑似信息缺失' },
    R13: { type: '字幕格式', level: 'hard', name: '全角字母数字' },
    R14: { type: '字幕格式', level: 'soft', name: '连续空格' },
    R15: { type: '字幕格式', level: 'soft', name: '重复词' }
  };

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^a-z0-9'\u4e00-\u9fa5 ]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function containsTerm(text, term) {
    const t = norm(term);
    if (!t) return true;
    return (' ' + norm(text) + ' ').indexOf(' ' + t + ' ') >= 0;
  }

  /* 句首常见词，避免把句子开头的大写词误当人名 */
  const STOP_WORDS = new Set(('sorry no yes yeah hello hi hey wait look well please okay ok thanks thank why what how who where when ' +
    'but and so if then that this it i you he she we they the a an my your his her our their ' +
    'sir ma am mr mrs miss doctor captain boss god oh damn stop come go let do did did you are ' +
    'can could would should will shall may might must not never just still only even also').split(/\s+/));

  function guessVariant(text, expect) {
    const tokens = String(text || '').match(/\b[A-Z][a-zA-Z'’-]{1,}\b/g) || [];
    const ex = new Set(norm(expect).split(' ').filter(Boolean));
    const bad = [];
    tokens.forEach(t => {
      const low = t.toLowerCase();
      if (t.length < 4) return;                      // 短词多半是冠词 / 姓氏缩写，猜不准就别猜
      if (ex.has(low) || STOP_WORDS.has(low)) return;
      if (bad.indexOf(t) < 0) bad.push(t);
    });
    return bad.slice(0, 2).join(' / ');
  }

  /**
   * 单条字幕的规则校验
   * @param {{src?:string,tgt?:string,start:number,end:number}} cue
   * @param {{spec:object,dict?:Array,lang?:string,prev?:object}} ctx
   */
  function lintCue(cue, ctx) {
    const spec = (ctx && ctx.spec) || SPECS.vertical;
    const dict = (ctx && ctx.dict) || [];
    const lang = (ctx && ctx.lang) || 'EN';
    const prev = ctx && ctx.prev;
    const out = [];
    const t = String(cue.tgt == null ? '' : cue.tgt).trim();
    const s = String(cue.src == null ? '' : cue.src).trim();
    const dur = cue.end - cue.start;
    const lines = t ? t.split('\n') : [];

    const push = (rule, note, extra) => {
      const r = RULES[rule];
      out.push(Object.assign({ rule: rule, type: r.type, level: r.level, ruleName: r.name, note: note }, extra || {}));
    };

    if (!t) push('R01', '本条无译文，等同整句漏译。');

    if (!(cue.end > cue.start)) {
      push('R02', `起止时间异常：${msToTC(cue.start)} → ${msToTC(cue.end)}。`);
    } else if (dur > spec.maxDur) {
      push('R03', `时长 ${(dur / 1000).toFixed(1)}s，超过档位上限 ${(spec.maxDur / 1000).toFixed(1)}s，建议拆条或压缩。`);
    }

    if (prev && isFinite(prev.end)) {
      if (cue.start < prev.end) {
        push('R04', `与上一条重叠 ${((prev.end - cue.start) / 1000).toFixed(2)}s。`);
      } else if (t && (cue.start - prev.end) > 0 && (cue.start - prev.end) < spec.minGap) {
        // 无缝相邻是字幕常态，只有「有缝且太窄」才算闪烁风险；按帧数表达便于交付对齐
        const gap = cue.start - prev.end;
        const fps = fpsOf(spec);
        push('R05', `与上一条间隙仅 ${gap}ms（约 ${framesBetween(gap, fps).toFixed(1)} 帧 @${fps}fps），短于档位下限 ${spec.minGap}ms / ${minGapFrames(spec)} 帧，易闪跳。`);
      }
    }

    if (lines.length > spec.maxLines) push('R06', `共 ${lines.length} 行，超过档位上限 ${spec.maxLines} 行。`);

    const over = lines.map((l, i) => ({ i: i + 1, n: charLen(l) })).filter(x => x.n > spec.maxChar);
    if (over.length) {
      push('R07', `第 ${over.map(o => o.i).join('、')} 行 ${over.map(o => o.n).join(' / ')} 字符，超过单行上限 ${spec.maxChar}。`);
    }

    if (t && dur > 0) {
      const c = cps(t, dur);
      if (c > spec.maxCPS) push('R08', `阅读速度 ${c.toFixed(1)} 字符/秒，高于档位上限 ${spec.maxCPS}，观众跟不上。`);
    }

    /* 中文标点/汉字只在目标语为西文时算残留；ZH 译文使用中文标点是正确的。
       漫剧硬字幕常把中文词烧进译文，必须连汉字一起拦，不能只查标点。 */
    if (lang !== 'ZH') {
      const cnPunct = t.match(/[，。；：、！？]/);
      const cnChars = t.match(/[\u4e00-\u9fff]+/g);
      if (cnPunct || cnChars) {
        push('R09', cnPunct
          ? '译文残留中文标点「' + cnPunct[0] + '」，需替换为目标语标点。'
          : '译文残留汉字「' + cnChars[0] + '」，疑似硬字幕串入，须替换为目标语。');
      }
    }

    if (t && /^[a-z]/.test(t) && /^[A-Za-z]{2,}$/.test(lang)) push('R10', '首字母未大写。');

    /* 交付级排版：全角 / 双空格 / 复制粘贴残留的重复词，都是确定性问题，不依赖语义判断 */
    if (/[Ａ-Ｚａ-ｚ０-９]/.test(t)) push('R13', '译文含全角字母或数字，目标语须用半角，平台会按编码错误打回。');
    if (/ {2,}/.test(t)) push('R14', '译文含连续空格，交付前应合并为单个空格。');
    /* 单个词或「首名 + 姓氏」双词专名重复都要拦（漫剧人名重复是高频错误） */
    const dup = t.match(/\b((?:[A-Za-z][A-Za-z']{1,}\s+)?[A-Za-z][A-Za-z']{1,})\s+\1\b/i);
    if (dup) push('R15', '疑似重复词「' + dup[1] + '」，多为复制粘贴残留。');

    /* R11 定名一致性：词表由外部提供（--terms），不靠猜。
       两条独立判据——①禁用写法命中即可判，不需要源文；②源文出现该词但译文未采用定名。 */
    if (t && dict.length) {
      const seenTerm = {};
      dict.forEach(d => {
        if (!d || !d.expect) return;
        const key = norm(d.src || d.expect) + '|' + norm(d.expect);
        if (seenTerm[key]) return;

        const bads = d.bad ? (Array.isArray(d.bad) ? d.bad : String(d.bad).split(/[;|,]/)) : [];
        for (let bi = 0; bi < bads.length; bi++) {
          const b = String(bads[bi] || '').trim();
          if (!b || !containsTerm(t, b)) continue;
          seenTerm[key] = 1;
          push('R11',
            `「${d.src || d.expect}」定名为 ${d.expect}，本条出现禁用写法「${b}」，跨集必须统一。`,
            { term: d.src, expect: d.expect, found: b, by: 'blacklist' });
          return;
        }

        if (!s || !d.src) return;
        if (norm(s).indexOf(norm(d.src)) < 0) return;
        if (containsTerm(t, d.expect)) return;
        seenTerm[key] = 1;
        const v = guessVariant(t, d.expect);
        push('R11',
          `「${d.src}」定名为 ${d.expect}，本条未采用该定名${v ? '（疑似写作 ' + v + '）' : ''}，跨集必须统一。`,
          { term: d.src, expect: d.expect, found: v, by: 'source' });
      });
    }

    if (t && s) {
      const ratio = LANG_RATIO[lang] || 1.8;
      const need = charLen(s) * ratio * 0.55;
      if (charLen(s) >= 6 && charLen(t) < need) {
        push('R12', `译文 ${charLen(t)} 字符，源文 ${charLen(s)} 字，按 ${lang} 常规长度比偏低，疑似信息缺失。`);
      }
    }

    return out;
  }

  /* ============================================================
     五半、语义初筛：本地确定性启发式 + 可插拔模型接口
     这里不是大模型。每条结论都必须来自「源文触发词 + 译文缺少对应表达」的可核对证据，
     只出 soft 存疑，绝不进入硬错误计数。接真实模型时把结果写入 item.semantic，
     由 analyzeItem 合并；两者同一片段同一类型只保留一条，优先模型输出。
     ============================================================ */
  const SEMANTIC = {
    idiom: [
      { w: '吃狗粮', ok: /treated like|like a stray|bullied|looked down|despreciad/i, tip: '比喻受气、不被当人看，字面直译海外观众读不出这层意思' },
      { w: '看人脸色', ok: /at the mercy|beholden|please others|approval|agrado/i, tip: '指寄人篱下、要看别人态度行事' },
      { w: '家产', ok: /estate|inheritance|fortune|legacy|herencia|patrimonio/i, tip: '门第与家族资产这层语境容易被窄化' },
      { w: '门第', ok: /family status|pedigree|social standing|linaje/i, tip: '社会地位含义，不只是「家」' },
      { w: '面子', ok: /face|honor|reputation|dignidad/i, tip: '人情社会里的体面，直译 face 未必成立' },
      { w: '走后门', ok: /pull strings|favoritism|back door|influencia/i, tip: '指靠关系办事，非字面「后门」' },
      { w: '穿小鞋', ok: /make things difficult|hassle|set up|obstacul/i, tip: '指暗中刁难' },
      { w: '泼冷水', ok: /pour cold water|dampen|discourage|desanimar/i, tip: '指打击热情' },
      { w: '背锅', ok: /take the blame|scapegoat|culpable/i, tip: '指替别人承担过错' },
      { w: '生不如死', ok: /worse than death|living hell|rather die|peor que morir/i, tip: '极端痛苦的夸张表达' }
    ],
    emotion: {
      src: ['一走了之', '后悔', '逼我', '别逼', '敢动', '生不如死', '怒', '气死', '混蛋', '滚', '闭嘴', '羞辱', '对不对', '居然', '竟然'],
      tgt: /(!|never|dare|regret|furious|angry|damn|hate|shut up|get out|how could|idiot|jamás|nunca|odio|maldito|enfadad|inútil|marah|benci|tidak pernah|jangan|jamais|haine|putain|merde)/i
    },
    /* 对照词覆盖 EN / ES / ID / MS / PT / FR，避免把正确的小语种译文误报成漏译 */
    infer: [
      { w: '第三秒', ok: /third second|second 3|3rd second|tercer segundo|detik ketiga/i },
      { w: '当年', ok: /back then|in those days|years ago|at the time|entonces|antes|dulu|waktu itu|saat itu|naquela época/i },
      { w: '十分钟', ok: /ten minutes|10 minutes|diez minutos|sepuluh menit|dez minutos/i },
      { w: '不止', ok: /more than|not only|not just|más de|lebih dari|mais de/i },
      { w: '早就', ok: /already|all along|from the start|from the beginning|desde el principio|sudah|sejak awal|déjà/i },
      { w: '我们两个', ok: /the two of us|both of us|the two|nosotros dos|kita berdua|nós dois/i },
      { w: '第一次', ok: /first time|primera vez|pertama kali|primeira vez/i },
      { w: '三年', ok: /three years|3 years|tres años|tiga tahun|3 tahun|três anos|trois ans/i },
      { w: '那天夜里', ok: /that night|esa noche|malam itu|noite passada|nuit-là/i }
    ],
    stage: [
      { w: '低声', ok: /whisper|under .{0,12}breath|low voice|murmur|susurr/i },
      { w: '大声', ok: /shout|yell|loud|grit/i },
      { w: '哭腔', ok: /cry|tear|sob|llor/i },
      { w: '冷笑', ok: /sneer|cold laugh|scoff|risa fría/i }
    ]
  };

  /** 本地语义初筛：确定性、零幻觉，只给 soft 与证据 */
  function semanticScan(cue, ctx) {
    const s = String(cue && cue.src != null ? cue.src : '').trim();
    const t = String(cue && cue.tgt != null ? cue.tgt : '').trim();
    const out = [];
    if (!s || !t) return out;
    const add = (type, note, evidence) => out.push({
      type: type, layer: 'semantic', by: 'local', level: 'soft',
      note: note, evidence: evidence || [], ruleName: '语义初筛'
    });

    const idioms = SEMANTIC.idiom.filter(r => s.indexOf(r.w) >= 0 && !r.ok.test(t));
    if (idioms.length) {
      add('文化崩塌', idioms.map(r => '「' + r.w + '」' + r.tip).join('；') + '。译文未见对应表达，需译审确认，不作为硬错误。',
        ['触发词：' + idioms.map(r => r.w).join('、')]);
    }

    const emo = SEMANTIC.emotion.src.filter(w => s.indexOf(w) >= 0);
    if (emo.length && !SEMANTIC.emotion.tgt.test(t)) {
      add('情绪漂移', '源文含「' + emo.join('、') + '」这类强语气，译文未检出相应语气标记，配音时可能被抹平。', ['触发词：' + emo.join('、')]);
    }

    const inf = SEMANTIC.infer.filter(r => s.indexOf(r.w) >= 0 && !r.ok.test(t));
    if (inf.length) {
      add('推理断裂', '源文限定信息「' + inf.map(r => r.w).join('、') + '」在译文中没有对应表达，后续复盘可能对不上。', ['限定词：' + inf.map(r => r.w).join('、')]);
    }

    const stage = SEMANTIC.stage.filter(r => s.indexOf(r.w) >= 0 && !r.ok.test(t));
    if (stage.length) {
      add('配音错配', '源文标注「' + stage.map(r => r.w).join('、') + '」，译文未保留对应表演提示，需对照音轨。', ['舞台提示：' + stage.map(r => r.w).join('、')]);
    }
    return out;
  }

  /* 真实模型接口：注入后由调用方异步写入 item.semantic，落盘的是「模型输出」事实 */
  let semanticProvider = null;
  function setSemanticProvider(fn) { semanticProvider = typeof fn === 'function' ? fn : null; return !!semanticProvider; }
  function hasSemanticProvider() { return !!semanticProvider; }
  function runSemantic(item, ctx) {
    if (!semanticProvider || !item) return Promise.resolve([]);
    return Promise.resolve()
      .then(() => semanticProvider(item.segs || [], ctx || {}))
      .then(rows => {
        const out = (rows || []).filter(r => r && r.type && r.note).map(r => ({
          seg: Math.max(0, +r.seg || 0), type: String(r.type), note: String(r.note),
          by: 'model', evidence: r.evidence || []
        }));
        item.semantic = out;   /* 只落模型输出，issue 仍由 core 实时推导 */
        return out;
      })
      .catch(() => []);
  }

  /* ============================================================
     六、条目分析（规则 + 语义层合并）
     ============================================================ */
  function analyzeItem(item, ctx) {
    const spec = ctx.spec, dict = ctx.dict || [];
    const issues = [];
    (item.segs || []).forEach((seg, i) => {
      const seen = {};
      const pushSem = m => {
        if (!m || !m.type || seen[m.type]) return;
        seen[m.type] = 1;
        issues.push({
          rule: (m.by === 'local' ? 'S-' : 'M-') + m.type, type: m.type,
          level: 'soft', layer: m.layer || 'semantic', by: m.by || 'local',
          seg: i, note: m.note || '', evidence: m.evidence || [],
          ruleName: m.by === 'local' ? '语义初筛' : '模型初筛'
        });
      };
      /* 1) 历史演示标注（兼容旧数据，新数据已不再硬编码） */
      (seg.model || []).forEach(m => pushSem(Object.assign({}, m, { by: 'model', layer: 'model' })));
      /* 2) 真实模型输出（item.semantic，由 runSemantic 注入） */
      (item.semantic || []).filter(m => m && (+m.seg || 0) === i).forEach(pushSem);
      /* 3) 本地确定性启发式；ctx.semantic === false 可关闭（用于纯规则测试） */
      if (ctx.semantic !== false) semanticScan(seg, { lang: item.lang }).forEach(pushSem);
      lintCue(seg, { spec: spec, dict: dict, lang: item.lang, prev: i > 0 ? item.segs[i - 1] : null })
        .forEach(x => issues.push(Object.assign({ seg: i, layer: 'rule' }, x)));
    });
    const hard = issues.filter(x => x.level === 'hard').length;
    const soft = issues.filter(x => x.level === 'soft').length;
    const score = Math.max(0, Math.min(100, 100 - hard * 16 - soft * 5));
    const types = [];
    issues.forEach(x => { if (types.indexOf(x.type) < 0) types.push(x.type); });
    return {
      issues: issues, hard: hard, soft: soft, score: score, types: types,
      severity: hard ? 'hard' : (soft ? 'soft' : 'none'),
      head: issues.length ? issues[0] : null
    };
  }

  /* ============================================================
     七、跨集跨语种定名漂移
     ============================================================ */
  function variantReport(items, dict) {
    const map = {};
    (items || []).forEach(item => {
      (item.segs || []).forEach(seg => {
        const s = seg.src || '', t = seg.tgt || '';
        if (!s) return;
        dict.forEach(d => {
          if (!d || !d.src || !d.expect) return;
          if (String(s).indexOf(d.src) < 0) return;
          const key = d.src;
          if (!map[key]) map[key] = { src: d.src, expect: d.expect, kind: d.kind || 'bible', variants: {}, codes: {} };
          let v;
          if (containsTerm(t, d.expect)) v = d.expect;
          else v = guessVariant(t, d.expect) || '（定名缺失）';
          map[key].variants[v] = (map[key].variants[v] || 0) + 1;
          if (!map[key].codes[v]) map[key].codes[v] = [];
          if (map[key].codes[v].indexOf(item.code) < 0) map[key].codes[v].push(item.code);
        });
      });
    });
    return Object.keys(map).map(k => {
      const r = map[k];
      const list = Object.keys(r.variants).map(v => ({ text: v, count: r.variants[v], codes: r.codes[v], ok: v === r.expect }))
        .sort((a, b) => (b.ok - a.ok) || (b.count - a.count));
      return Object.assign({}, r, { list: list, drifted: list.filter(x => !x.ok).length > 0, total: list.reduce((a, x) => a + x.count, 0) });
    }).sort((a, b) => (b.drifted - a.drifted) || (b.total - a.total));
  }

  /* ============================================================
     八、统计口径
     ============================================================ */
  function summarize(items, getDerived) {
    const rows = items || [];
    const counts = { '待复核': 0, '通过': 0, '退回': 0, '仲裁': 0 };
    const dist = {}, distLevel = {};
    const langs = {}, eps = {}, reviewers = {};
    let hardItems = 0, softItems = 0, issueTotal = 0, flaggedSegs = 0;

    rows.forEach(it => {
      if (counts[it.status] === undefined) counts[it.status] = 0;
      counts[it.status]++;
      const d = getDerived ? getDerived(it) : null;
      if (d) {
        if (d.hard) hardItems++;
        else if (d.soft) softItems++;
        issueTotal += d.issues.length;
        const segSet = {};
        d.issues.forEach(x => {
          segSet[x.seg] = 1;
          dist[x.type] = (dist[x.type] || 0) + 1;
          distLevel[x.type] = distLevel[x.type] || { hard: 0, soft: 0 };
          distLevel[x.type][x.level]++;
        });
        flaggedSegs += Object.keys(segSet).length;
      }
      const L = it.lang || '—';
      langs[L] = langs[L] || { total: 0, pass: 0, rework: 0, arb: 0, pending: 0 };
      langs[L].total++;
      if (it.status === '通过') langs[L].pass++;
      if (it.status === '退回') langs[L].rework++;
      if (it.status === '仲裁') langs[L].arb++;
      if (it.status === '待复核') langs[L].pending++;
      const E = it.ep || '—';
      eps[E] = eps[E] || { total: 0, pass: 0, rework: 0, pending: 0, arb: 0 };
      eps[E].total++;
      if (it.status === '通过') eps[E].pass++;
      if (it.status === '退回') eps[E].rework++;
      if (it.status === '待复核') eps[E].pending++;
      if (it.status === '仲裁') eps[E].arb++;
      if (it.reviewer && it.reviewer !== '—') reviewers[it.reviewer] = (reviewers[it.reviewer] || 0) + 1;
    });

    const total = rows.length;
    const pct = n => total ? Math.round(n / total * 100) : 0;
    return {
      total: total,
      counts: counts,
      pending: counts['待复核'] || 0,
      pass: counts['通过'] || 0,
      rework: counts['退回'] || 0,
      arb: counts['仲裁'] || 0,
      passRate: pct(counts['通过'] || 0),
      reworkRate: pct(counts['退回'] || 0),
      arbRate: pct(counts['仲裁'] || 0),
      hardItems: hardItems, softItems: softItems, issueTotal: issueTotal, flaggedSegs: flaggedSegs,
      dist: Object.keys(dist).map(k => ({ type: k, count: dist[k], hard: (distLevel[k] || {}).hard || 0, soft: (distLevel[k] || {}).soft || 0 }))
        .sort((a, b) => b.count - a.count),
      langs: Object.keys(langs).sort().map(k => ({ lang: k, total: langs[k].total, pass: langs[k].pass, rework: langs[k].rework, arb: langs[k].arb, pending: langs[k].pending, rate: langs[k].total ? Math.round(langs[k].pass / langs[k].total * 100) : 0 })),
      eps: Object.keys(eps).sort().map(k => ({ ep: k, total: eps[k].total, pass: eps[k].pass, rework: eps[k].rework, pending: eps[k].pending, arb: eps[k].arb, rate: eps[k].total ? Math.round(eps[k].pass / eps[k].total * 100) : 0 })),
      reviewers: reviewers
    };
  }

  /* ============================================================
     九、源文 / 译文配对与分组
     ============================================================ */
  function pairCues(srcCues, tgtCues) {
    const tg = tgtCues || [];
    if (!srcCues || !srcCues.length) return tg.map(c => ({ start: c.start, end: c.end, src: '', tgt: c.text }));
    if (srcCues.length === tg.length) {
      return tg.map((c, i) => ({ start: c.start, end: c.end, src: srcCues[i].text, tgt: c.text }));
    }
    return tg.map(c => {
      let best = null, bd = Infinity;
      srcCues.forEach(s => { const d = Math.abs(s.start - c.start); if (d < bd) { bd = d; best = s; } });
      return { start: c.start, end: c.end, src: best && bd <= 1500 ? best.text : '', tgt: c.text };
    });
  }

  /**
   * 把命中的字幕条分组成复核条目：命中条 + 下一条无问题条（作上下文）
   */
  function groupForReview(cues, opts) {
    const spec = opts.spec, dict = opts.dict || [], lang = opts.lang, ep = opts.ep;
    const linted = cues.map((c, i) => ({ c: c, i: i, issues: lintCue(c, { spec: spec, dict: dict, lang: lang, prev: cues[i - 1] }) }));
    const used = {}, out = [];
    let seq = opts.startSeq || 0;
    linted.forEach((L, k) => {
      if (used[L.i]) return;
      if (!L.issues.length) return;
      used[L.i] = 1;
      const segs = [{ start: L.c.start, end: L.c.end, src: L.c.src, tgt: L.c.tgt, issues: L.issues }];
      const nx = linted[k + 1];
      if (nx && !nx.issues.length && !used[nx.i]) {
        used[nx.i] = 1;
        segs.push({ start: nx.c.start, end: nx.c.end, src: nx.c.src, tgt: nx.c.tgt, issues: [] });
      }
      const ctx = cues.slice(Math.max(0, L.i - 2), L.i).map(c => c.src || c.tgt).join(' ');
      seq++;
      out.push({ ep: ep, lang: lang, segs: segs, ctx: ctx, seq: seq, _cueIndex: L.i });
    });
    return out;
  }

  /* ============================================================
     术语冷启动：从已导入的字幕里挖「疑似专名」，减少手工录 Bible。
     只出候选不下结论 —— 中文按「姓氏 + 1~2 字」，英文按非停用词的大写词，
     都要求重复出现，最终由人确认后再写进 Bible。
     ============================================================ */
  const CN_SURNAME = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤';
  /* 以姓氏开头但极常见的普通词，避免把「高兴」「江湖」当人名 */
  const CN_FALSE = new Set(('高兴 高级 高度 高手 江湖 江边 白天 白色 白菜 石头 石油 金色 金子 金黄 马路 马上 木头 木材 ' +
    '万元 万一 万事 千万 方向 方便 于是 段落 雷同 武力 武器 严重 严格 任何 任务 苏醒 陆地 范文 叶子 胡子 胡同 ' +
    '毛病 毛孔 面子 莫名 莫非 孔子 向上 汤水 钱款 曾经 温暖 温柔 灰尘 陈旧 张嘴 张口 商家 夏日 夏天 常常 ' +
    '华丽 华人 华山 白玉 王者 家人 家具 高处 高中 高等 高手 阳光 阳台 林子 村庄 江水 河水 石头').split(/\s+/));

  function extractNameCandidates(cues, opts) {
    opts = opts || {};
    const bible = opts.bible || [];
    const knownZh = {}, knownEn = {};
    bible.forEach(b => {
      if (b.role) knownZh[b.role] = true;
      String(b.en || '').split(/\s+/).forEach(w => { if (w) knownEn[w.toLowerCase()] = true; });
    });

    const c2 = {}, c3 = {}, en = {};
    const bump = (bag, key, ep) => {
      const r = bag[key] || (bag[key] = { text: key, count: 0, eps: {} });
      r.count++;
      if (ep) r.eps[ep] = 1;
    };

    (cues || []).forEach(cue => {
      const ep = cue.ep || '';
      const src = String(cue.src || '');
      const tgt = String(cue.tgt || '');

      const re3 = new RegExp('([' + CN_SURNAME + '][\\u4e00-\\u9fa5]{2})', 'g');
      let m;
      while ((m = re3.exec(src))) bump(c3, m[1], ep);
      const re2 = new RegExp('([' + CN_SURNAME + '][\\u4e00-\\u9fa5])', 'g');
      while ((m = re2.exec(src))) bump(c2, m[1], ep);

      /* 连续大写词合成一个专名（Su Wan 不拆成 Su + Wan） */
      const tw = tgt.match(/[A-Z][a-zA-Z'’-]{1,}(?:\s+[A-Z][a-zA-Z'’-]{1,})*/g) || [];
      tw.forEach(w => {
        const low = w.toLowerCase().replace(/[^a-z]/g, '');
        if (low.length < 2 || STOP_WORDS.has(low) || knownEn[low]) return;
        if (/^(im|ill|ive|id|youre|its|thats|dont|cant|wont|hes|shes|theyre|were|weve)$/.test(low)) return;
        bump(en, w, ep);
      });
    });

    const rows = (bag, min) => Object.keys(bag)
      .filter(k => bag[k].count >= min)
      .map(k => ({
        text: bag[k].text, count: bag[k].count,
        eps: Object.keys(bag[k].eps).sort(),
        inBible: !!knownZh[bag[k].text]
      }))
      .sort((a, b) => b.eps.length - a.eps.length || b.count - a.count);

    /* 三字名优先：三字版本重复出现时，抑制它的两字前缀（林晚晚 ≠ 林晚） */
    const three = rows(c3, 2).filter(r => !CN_FALSE.has(r.text));
    const threeTexts = three.map(r => r.text);
    const two = rows(c2, 2).filter(r => {
      if (CN_FALSE.has(r.text) || threeTexts.indexOf(r.text) >= 0) return false;
      if (/[家氏]$/.test(r.text)) return false;   /* 「顾家 / 沈氏」是家族称谓，不是人名 */
      return !threeTexts.some(t => t.indexOf(r.text) === 0);
    });

    return {
      people: three.concat(two).slice(0, 12),
      terms: rows(en, 2).slice(0, 10)
    };
  }

  function pad2(n) { return pad(n, 2); }
  function pad3(n) { return pad(n, 3); }

  /* ============================================================
     九、项目配置与外部术语表
     这两块是为了让工具能进真实团队：阈值不再被 7 个档位锁死，
     定名不再靠双语对齐猜，而是读客户自己的词表。
     ============================================================ */
  const SPEC_KEYS = ['maxChar', 'maxLines', 'maxCPS', 'minDur', 'maxDur', 'minGap', 'fps', 'minGapFrames'];

  /**
   * 把项目级覆盖参数叠加到档位上（来自 --config / .locagate.json）
   * 只认白名单字段：拼错的键不会被静默忽略，而是收进 unknownKeys 由调用方报警。
   */
  function applyOverrides(spec, overrides) {
    const out = Object.assign({}, spec || SPECS.vertical);
    out.unknownKeys = [];
    if (!overrides) return out;
    Object.keys(overrides).forEach(k => {
      if (k === 'id' || k === 'name' || k === 'meta') return;
      const v = overrides[k];
      if (SPEC_KEYS.indexOf(k) < 0) { out.unknownKeys.push(k); return; }
      if (typeof v !== 'number' || !isFinite(v)) { out.unknownKeys.push(k); return; }
      out[k] = v;
    });
    /* 帧率变了但没显式给间隙时，按原「帧数」重算毫秒，别把帧语义冲掉 */
    if (overrides.fps && !overrides.minGap && !overrides.minGapFrames) {
      out.minGap = Math.round(1000 * minGapFrames(out) / out.fps);
    }
    if (overrides.minGapFrames && !overrides.minGap) {
      out.minGap = Math.round(1000 * out.minGapFrames / (out.fps || 25));
    }
    return out;
  }

  const HEADER_WORDS = ['src', 'source', '源', '源文', '原文', 'term', '术语'];
  const HEADER_TARGET = ['expect', 'target', '定名', '译文', '译名', '统一的', '统一译名'];

  function splitRow(line, forceSep) {
    const sep = forceSep || (line.indexOf('\t') >= 0 ? '\t' : ',');
    const cells = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i++; }
        else quoted = !quoted;
      } else if (ch === sep && !quoted) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells;
  }

  function normalizeGlossary(list) {
    const out = [];
    const seen = {};
    (list || []).forEach(d => {
      if (!d) return;
      const src = String(d.src == null ? '' : d.src).trim();
      const expect = String(d.expect == null ? '' : d.expect).trim();
      if (!expect) return;
      let bad = d.bad;
      if (bad == null) bad = [];
      else if (!Array.isArray(bad)) bad = String(bad).split(/[;|]/);
      bad = bad.map(x => String(x == null ? '' : x).trim()).filter(Boolean);
      const key = norm(src) + '|' + norm(expect);
      if (seen[key]) {
        const prev = seen[key];
        bad.forEach(b => { if (prev.bad.indexOf(b) < 0) prev.bad.push(b); });
        return;
      }
      const rec = { src: src, expect: expect, bad: bad };
      seen[key] = rec;
      out.push(rec);
    });
    return out;
  }

  /**
   * 解析外部术语表。支持 CSV / TSV / JSON。
   * 列序：源文, 定名, 禁用写法（分号分隔，可省略）
   * 首行若是表头（src/源文 … expect/定名）自动跳过；# 开头为注释行。
   */
  function parseGlossary(text, fmt) {
    const raw = String(text || '').replace(/^\uFEFF/, '');
    const f = String(fmt || '').toLowerCase();
    if (f === 'json' || /^\s*[[{]/.test(raw)) {
      let data;
      try { data = JSON.parse(raw); }
      catch (e) { throw new Error('术语表 JSON 解析失败：' + e.message); }
      const list = Array.isArray(data) ? data : (data.terms || data.glossary || []);
      if (!Array.isArray(list)) throw new Error('术语表 JSON 须为数组，或含 terms 数组');
      return normalizeGlossary(list);
    }
    const rows = raw.split(/\r?\n/).filter(l => l.trim() && l.trim().charAt(0) !== '#');
    const out = [];
    rows.forEach((line, i) => {
      const cells = splitRow(line, f === 'tsv' ? '\t' : null);
      if (i === 0) {
        const a = norm(cells[0]), b = norm(cells[1]);
        if (HEADER_WORDS.indexOf(a) >= 0 && HEADER_TARGET.indexOf(b) >= 0) return;
      }
      const rec = { src: String(cells[0] || '').trim(), expect: String(cells[1] || '').trim() };
      if (cells[2]) rec.bad = String(cells[2]).trim();
      if (!rec.expect) return;
      out.push(rec);
    });
    return normalizeGlossary(out);
  }

  return {
    VERSION: VERSION,
    SPECS: SPECS, FPS_CHOICES: FPS_CHOICES, specOf: specOf, LANG_RATIO: LANG_RATIO, RULES: RULES,
    SPEC_KEYS: SPEC_KEYS, applyOverrides: applyOverrides, parseGlossary: parseGlossary,
    fpsOf: fpsOf, frameOf: frameOf, framesBetween: framesBetween, minGapFrames: minGapFrames,
    pad: pad, pad2: pad2, pad3: pad3,
    tcToMs: tcToMs, msToTC: msToTC, charLen: charLen, cps: cps,
    parseSRT: parseSRT, parseVTT: parseVTT, parseASS: parseASS, parseSubtitle: parseSubtitle,
    detectMeta: detectMeta,
    norm: norm, containsTerm: containsTerm, guessVariant: guessVariant,
    lintCue: lintCue, analyzeItem: analyzeItem,
    semanticScan: semanticScan, setSemanticProvider: setSemanticProvider,
    hasSemanticProvider: hasSemanticProvider, runSemantic: runSemantic,
    variantReport: variantReport, summarize: summarize,
    pairCues: pairCues, groupForReview: groupForReview,
    extractNameCandidates: extractNameCandidates
  };
});
