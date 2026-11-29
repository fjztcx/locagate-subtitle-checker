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
    /* 浏览器端没有 require，旧实现直接回落 '0.0.0'，第三方嵌入忘了设属性时导出的 JSON
       会带一个看似合法、实则虚假的版本号，比没有版本更误导（六审 L-08）。
       改为读 <html data-locagate-version>（与 package.json 由测试断言锁成一致）；
       读不到就返回 'unknown'，明确表示「版本未知」而不是「版本是 0.0.0」。 */
    try {
      const doc = (typeof globalThis !== 'undefined') ? globalThis.document : null;
      if (doc && doc.documentElement && doc.documentElement.getAttribute) {
        const v = doc.documentElement.getAttribute('data-locagate-version');
        if (v) return String(v).trim();
      }
    } catch (e) { /* 无 DOM 环境 */ }
    return 'unknown';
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
    /* 原出处用 bbc.co.uk（第三方权威资料仍引用此链）；BBC 正在把部分内容迁到 bbc.com，
       故并列 altUrl。2026-11-27 实测两个域名在受限网络下均不可达，不做「哪个已失效」的断言。 */
    url: 'https://www.bbc.co.uk/accessibility/forproducts/guides/subtitles',
    altUrl: 'https://www.bbc.com/accessibility/forproducts/guides/subtitles',
    official: true,
    note: '广播 Teletext 37 字符/行、横屏最多 2 行（竖屏 9:16 允许 3 行）、160–180 词/分（约 0.33–0.375 秒/词）。BBC 按词/分计，此处的 CPS 是由 180 词/分折算的等效值。链接若失效，两个域名都试一次或到 BBC Accessibility 站内检索。'
  };
  const CUSTOM = {
    src: '行业惯例值（非平台官方标准）',
    url: '',
    official: false,
    note: '平台未公开字幕验收数字，这组值按「Netflix 非英语 17 CPS」收严后折算，仅作自检用；正式交付前请向平台索取《字幕交付规范》后改写。'
  };
  /* 中文规则只引用公开国家标准；字数 / CPS 属经验起点，不冒充平台规范。
     GB/T 15834-2011《标点符号用法》2012-06-01 实施；GB/T 15835-2011《出版物上数字用法》2011-11-01 实施。 */
  const ZH_NATIONAL = {
    src: 'GB/T 15834-2011《标点符号用法》 · GB/T 15835-2011《出版物上数字用法》',
    url: 'https://www.moe.gov.cn/ewebeditor/uploadfile/2015/01/13/20150113091154536.pdf',
    official: true,
    note: '标点 / 数字写法依据公开国标；单行字数与 CPS 为经验起点，非平台验收标准。国内平台未公开字幕数字规范，须用真实样本校准后再对客交付。'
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
    },
    /* 中文档位：数值为经验起点，用于自检；中文一字承载的信息量远高于拉丁字母，
       故不能沿用 vertical 的 38 字 / 17 CPS。真实平台数值拿到后用 .locagate.json 覆盖。 */
    zh_vertical: {
      id: 'zh_vertical', name: '中文竖屏短剧（经验起点）',
      maxChar: 20, maxLines: 2, maxCPS: 12, minDur: 700, maxDur: 6000, minGap: 80,
      fps: 25, minGapFrames: 2,
      meta: ZH_NATIONAL
    },
    manju: {
      id: 'manju', name: 'AI 漫剧（经验起点）',
      maxChar: 18, maxLines: 2, maxCPS: 13, minDur: 500, maxDur: 4500, minGap: 80,
      fps: 25, minGapFrames: 2,
      meta: ZH_NATIONAL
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
    /* 用 != null 而不是真值判断：显式 minGapFrames=0 是合法值（零间隙），
       否则会被当成未设置，回落到档位默认的 2 帧，与按 0ms 的实际判定不一致。 */
    if (spec.minGapFrames != null) return spec.minGapFrames;
    return Math.max(1, Math.round(spec.minGap / 1000 * fpsOf(spec)));
  }

  /* 各目标语相对中文的常规长度倍数（用于粗估漏译，只出 soft 提示） */
  const LANG_RATIO = {
    EN: 2.0, ES: 2.2, PT: 2.2, FR: 2.2, DE: 2.1, IT: 2.1,
    ID: 1.9, MS: 1.9, VI: 1.7, TH: 1.5, AR: 1.5, JA: 1.15, KO: 1.2, ZH: 1.0
  };

  /* R15 豁免词：这些词紧邻重复在自然英语里合法（"the way that that can be reversed"、
     "this, this way"、"had had"），不是复制粘贴残留。真实英文素材 2402 条实测得出。
     第二组是强调副词：复审 2026-11-27（L2-02）在同一批素材里指出残余 4 例误报，
     其中 "very, very" / "really, really"（含跨行）是英语口语的强调写法，不是残留。
     词表只增不减：宁可漏报一次复制粘贴，也不能让合规译稿稳定报红。 */
  const R15_SKIP = new Set(('that this as and but it is was were have has had can could ' +
    'do did does will would of in on at to for with a an the no not yes yeah ok okay ' +
    'well oh ah ha haha hey mm hmm so if ' +
    'very really so too absolutely completely totally quite pretty extremely truly ' +
    /* 非英语目标语的高频合法重复：法语反身代词（"vous vous levez"）、西语 "se se" 类结构。
       1332 条法语真实字幕实测："Vous vous" 是稳定误报，而 R15 是跨语种启用的 soft 规则，
       不给这些词开口子就等于让法语稿固定背一条噪音。 */
    'vous nous se me te que qui si très tout tous bien plus déjà moi toi lui on est sont ' +
    'pas ne non oui ' +
    'muy ya sí lo los las es son').split(' '));

  /* R15 的重复词扫描。两个硬要求：
     ① 词边界不能用 \b——JS 的 \b 只认 ASCII 单词字符，"affiliés\ns'intéressent" 会在
        é 与 s 之间出现边界，把法语省音切出来的单个 s 当成重复词（1332 条真实语料实测）。
        所以改成显式排除拉丁字母（含重音符），并要求重复词之后不再接字母或撇号。
     ② **不能用 lookbehind 后行断言**——Safari 16.4 之前不认这个语法，而正则字面量在
        脚本解析阶段就会抛 SyntaxError，整个 core/index.js 加载失败、演示页直接白屏。
        改成「前置字符放进捕获组」，扫描时剥掉第 1 组（三审 M3）。
        （这里刻意不写该语法符号本身，否则 grep 验收会把这个字符算进去。） */
  const R15_LATIN = '\\w\\u00C0-\\u024F';
  const R15_TAIL = '[A-Za-z\'\\u00C0-\\u024F]';
  const R15_ONE = new RegExp('(^|[^' + R15_LATIN + '])([A-Za-z][A-Za-z\']*)[\\s,]+\\2(?!' + R15_TAIL + ')', 'gi');
  const R15_TWO = new RegExp('(^|[^' + R15_LATIN + '])([A-Za-z][A-Za-z\']+)' +
    '[\\s,]+([A-Za-z][A-Za-z\']+)[\\s,]+\\2[\\s,]+\\3(?!' + R15_TAIL + ')', 'gi');

  function findDupRepeat(text) {
    const t = String(text || '');
    const scan = (re, twoWords) => {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(t)) !== null) {
        if (!m[0].length) { re.lastIndex++; continue; }
        if (R15_SKIP.has(m[2].toLowerCase())) continue;
        if (twoWords && R15_SKIP.has(m[3].toLowerCase())) continue;
        return m[0].slice(m[1].length).trim();
      }
      return '';
    };
    return scan(R15_ONE, false) || scan(R15_TWO, true);
  }

  /* ============================================================
     中文专用判据：只在 lang=ZH 时启用。
     全部只查「形式」，不查用词对错、错别字、内容合规——那些需要语义判断。
     ============================================================ */
  const ZH_REPEAT_OK = new Set(('哈呵嘻嘿呜啦叮咚嘟啪滴刷哗轰砰咔嚓嘎叽喳嘀嗒').split(''));
  /* 行首禁则 = 点号 + 标号后半。GB/T 15834-2011：点号不能出现在行首，
     引号/括号/书名号的后半也不能出现在行首。 */
  const ZH_HEAD_BAD = /^[，。、；：！？）】》」』”’]/;
  /* 行尾禁则只含标号前半（开引号、开括号）。
     2026-11-27 独立审查 H-06 指出：上一轮把 , ; : ! ? 收进行尾集合属越界——
     国标没有「行尾不得有逗号/问号」这条，而中文交付件里半角 ? ! 极常见，
     会造成稳定 hard 误报，直接破坏「hard 只来自确定性判据」的承诺。已收回。
     半角标点统一交给 R17 判，R19 不再重复。 */
  const ZH_TAIL_BAD = /[（【《「『“‘]$/;
  /* 省略号不得断开分处上行之末与下行之首（GB/T 15834-2011）；
     行首出现省略号说明断行位置错，但不算点号误用，故降为 soft。 */
  const ZH_HEAD_ELLIPSIS = /^(?:……|\.\.\.)/;
  /* 明确一对一的繁简字对；一对多（发/乾/后/里/台）故意不收，避免误报 */
  const ZH_SIMPLE_TRAD = [
    ['这', '這'], ['们', '們'], ['时', '時'], ['说', '說'], ['国', '國'], ['来', '來'],
    ['个', '個'], ['为', '為'], ['会', '會'], ['东', '東'], ['车', '車'], ['马', '馬'],
    ['鸟', '鳥'], ['龙', '龍'], ['书', '書'], ['见', '見'], ['学', '學'], ['电', '電'],
    ['话', '話'], ['语', '語'], ['读', '讀'], ['写', '寫'], ['无', '無'], ['开', '開'],
    ['关', '關'], ['问', '問'], ['间', '間'], ['还', '還'], ['进', '進'], ['过', '過'],
    ['长', '長'], ['对', '對'], ['应', '應'], ['当', '當'], ['实', '實'], ['体', '體'],
    ['点', '點'], ['类', '類'], ['风', '風'], ['云', '雲'], ['头', '頭'], ['线', '線'],
    ['变', '變'], ['动', '動'], ['叶', '葉'], ['确', '確'], ['礼', '禮'],
    ['丽', '麗'], ['声', '聲'], ['数', '數'], ['给', '給'], ['买', '買'], ['卖', '賣'],
    ['贵', '貴'], ['贱', '賤'], ['与', '與'], ['从', '從'], ['众', '眾'], ['爱', '愛']
  ];

  /** 提示语里回显原文时先截断。
      正文可能有几百字，整段回显会让终端单行 300+ 字符（实测 345 字符，复审 2026-11-27 r5）。
      只作用于「拼提示」这一步，判据本身仍然看完整文本。 */
  function clip(s, n) {
    const str = String(s == null ? '' : s);
    const max = n || 24;
    return str.length > max ? str.slice(0, max) + '…' : str;
  }

  /** R16：单字三连及以上；拟声叠字（哈哈哈、叮叮叮）放过。
      必须遍历全部匹配：第一个是拟声字不能掩盖同一条里的真重复。 */
  function zhRepeat(text) {
    const all = String(text || '').match(/([\u4e00-\u9fff])\1{2,}/g) || [];
    for (let i = 0; i < all.length; i++) {
      if (!ZH_REPEAT_OK.has(all[i].charAt(0))) return all[i];
    }
    return '';
  }

  /** R17：中文后的半角标点、三个点省略号、单个 U+2026；返回命中的写法。
      汉字后的单个句点 . 也算半角写法（M-4），但要放在「...」判据之后，
      否则「他没说完...」会被先判成普通句点，提示语失准。 */
  function zhHalfPunct(text) {
    const s = String(text || '');
    if (/[\u4e00-\u9fff]\s*\.\.\./.test(s)) return '...';
    const after = s.match(/[\u4e00-\u9fff]\s*[,;:!?.]/);
    if (after) return after[0].slice(-1);
    if (/(?:^|[^…])…(?:[^…]|$)/.test(s)) return '…';
    return '';
  }

  /** R18：同一条内简繁并现即提示；同字对优先列出，跨字对也要报（如「这個」）。 */
  function zhMixed(text) {
    const s = String(text || '');
    let anySimple = false, anyTrad = false;
    const hits = [];
    ZH_SIMPLE_TRAD.forEach(pair => {
      const hasS = s.indexOf(pair[0]) >= 0, hasT = s.indexOf(pair[1]) >= 0;
      if (hasS) anySimple = true;
      if (hasT) anyTrad = true;
      if (hasS && hasT && hits.length < 3) hits.push(pair[0] + '/' + pair[1]);
    });
    if (!anySimple || !anyTrad) return [];
    return hits.length ? hits : ['简繁字形混用'];
  }

  /** R20：带百分号的数值范围用了不合规的连接符。
      GB/T 15835-2011《出版物上数字用法》：数值范围用浪纹线「～」，表格中可用一字线「—」。
      所以：① 一字线 U+2014 是国标允许的写法，不报；
            ② 半角连字符 - 、en dash – 、全角连字符 － 都不是国标写法，报 soft 并给出两种合规写法。
      旧文案把「—」与「-」当同一件事说成"用了连接号"，等于把合规写法判成错误（复审 L2-03）。 */
  function zhRangeDash(text) {
    const m = String(text || '').match(/\d+(?:\.\d+)?%\s*[—–－\-]\s*\d+(?:\.\d+)?%/);
    if (!m) return null;
    const dash = (m[0].match(/[—–－\-]/) || [''])[0];
    if (dash === '\u2014') return null;
    return { text: m[0], dash: dash };
  }

  /* 语言别名：CN 是国家码（China），语种码是 ZH。中文用户写 --lang CN 是高频繁笔误，
     以前它被当成「某种未知的拉丁语」，中文规则 R16–R20 整组不启用、R09 反而把每一行
     的中文标点报成「残留汉字」，同一份稿子的通过率从 33.3% 直接掉到 0（五审 M-02）。
     别名在归一化里做掉，不留给调用方各自判断。 */
  const LANG_ALIAS = { CN: 'ZH', CHS: 'ZH', CHT: 'ZH', ZHO: 'ZH' };

  /** 语言码归一化：zh-CN / zh-Hans / zh_TW / ZH 都算中文；不从文件名猜。
      返回主码（ZH/EN/...），供 LANG_RATIO 与中文规则共用，避免各处判据不一致。 */
  function normLang(lang) {
    const s = String(lang == null ? '' : lang).trim().toUpperCase();
    if (!s) return '';
    const main = s.split(/[-_]/)[0];
    if (/^ZH/.test(main)) return 'ZH';
    return LANG_ALIAS[main] || main;
  }

  /** 是否中文交付 */
  function isZhLang(lang) { return normLang(lang) === 'ZH'; }

  /* 可接受的目标语。这不是「白名单限制能力」——规则本身与语种无关，只有 LANG_RATIO
     与中文规则集按语种分支。列表的意义是：拼错时明确报错，而不是静默按非中文跑。
     新增语种只需在 LANG_RATIO 里加一行，这里自动跟上。 */
  const KNOWN_LANGS = Object.keys(LANG_RATIO).sort();

  /**
   * 解析用户给的语种。返回 { raw, lang, known, alias }：
   *  lang 已归一化（别名替换后）；known=false 时调用方应当报错退出，不要硬着头皮跑。
   */
  function resolveLang(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return { raw: '', lang: '', known: true, alias: null };
    const lang = normLang(raw);
    const main = raw.toUpperCase().split(/[-_]/)[0];
    const alias = LANG_ALIAS[main] && LANG_ALIAS[main] !== main ? LANG_ALIAS[main] : null;
    return { raw: raw, lang: lang, known: KNOWN_LANGS.indexOf(lang) >= 0, alias: alias };
  }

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
    /* 分、秒超出 0–59 属非法时间码（如 00:99:99,999），必须返回 NaN 让 R02 报出来，
       不能算成一个合法值蒙混过关（2026-11-27 独立审查）。 */
    if (mi > 59 || se > 59) return NaN;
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

  /* 解析失败条目的统一形状：start / end 为 NaN，parseError 说明原因，rawTc 保留原始行。
     rawTc 是必须的——格式化函数会把 NaN 补成 00:00:00,000，报告端若只用 start/end，
     提示就变成「起止时间异常：00:00:00,000 → 00:00:00,000」，与真实原因（这一行不符合
     时间码格式）完全无关（复审 2026-11-27 H2-01）。 */
  function badCue(index, text, rawTc, reason, rawLine, code) {
    return {
      index: index, start: NaN, end: NaN, text: text,
      rawTc: String(rawTc == null ? '' : rawTc).trim(),
      /* rawLine 是完整原始行（ASS 的 Dialogue 行整行）。终端只显示截断后的时间码，
         完整内容只进 --json，避免报告里一行几百字（三审 M2）。 */
      rawLine: String(rawLine == null ? '' : rawLine).trim(),
      parseError: reason || '时间码无法解析',
      /* 机器可读的原因码。以前只有中文句子，CLI 靠正则反解它来决定「显示哪句短提示」，
         新增一类没加正则就掉进兜底，把「结束时间早于开始时间」说成「毫秒位数写错」——
         提示方向完全错（四审 M-01）。原因码由解析层给出，显示层只做映射。 */
      errorCode: code || 'TC_PARSE'
    };
  }

  function parseSRT(text) {
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = src.split(/\n{2,}/);
    const out = [];
    blocks.forEach(b => {
      const lines = b.split('\n').filter(l => l.trim() !== '');
      if (!lines.length) return;
      let idx = 0, num = null;
      /* 纯数字行只有在它后面紧跟时间码行时才是序号。正文里单独一行的数字
         （年份、集数、报价）曾经被当序号吃掉，`2024` 这样的台词静默消失（六审 A5）。 */
      if (/^\d+$/.test(lines[0].trim()) && lines.length > 1 && lines[1].indexOf('-->') >= 0) {
        num = +lines[0].trim(); idx = 1;
      }
      /* 时间码必须整行锚定：旧写法不锚行首，会把「-00:00:01,000」里的
         00:00:01,000 抠出来当合法起点，负号被无声吞掉（2026-11-27 独立审查 H-05）。
         末尾允许 SRT 的坐标参数（X1:.. Y1:..），其余一律判解析失败。
         毫秒 1–3 位：SRT 规范写三位，但老工具常导出两位；1.1.1 一度收紧到三位，
         把旧版能读的文件整条判坏（复审 2026-11-27 H2-02），已放宽并用测试锁住。 */
      const rawTc = String(lines[idx] || '');
      const tl = /^\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,3})(?:\s.*)?$/
        .exec(rawTc);
      const text = stripTags(lines.slice(idx + 1).join('\n'));
      if (!tl) {
        /* 有序号 / 正文却匹配不到时间码行：保留条目并标 parseError，
           交给 R02 报出来。以前直接 return 会让坏条从报告消失、通过率虚高（H-3）。 */
        if (lines.length > idx + 1 || rawTc.indexOf('-->') >= 0) {
          out.push(badCue(num || out.length + 1, text, rawTc, '时间码无法解析', rawTc, 'TC_PARSE'));
        } else if (out.length) {
          /* 正文里夹了空行时 split(/\n{2,}/) 会把同一条切成两块；
             后一块没有时间码，以前直接丢掉，译文被静默截断（2026-11-27 修）。
             注意此处正文从 idx 起（无序号时 idx=0），不能用上面按时间码行算的 text。 */
          const body = stripTags(lines.slice(idx).join('\n'));
          if (body) out[out.length - 1].text = (out[out.length - 1].text || '') + '\n' + body;
        }
        return;
      }
      const start = tcToMs(tl[1]), end = tcToMs(tl[2]);
      out.push({ index: num || out.length + 1, start: start, end: end, text: text, rawTc: rawTc.trim(),
        parseError: (isFinite(start) && isFinite(end)) ? '' : '时间码无法解析' });
    });
    return out;
  }

  function parseVTT(text) {
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = src.split(/\n{2,}/);
    const out = [];
    blocks.forEach(b => {
      const lines = b.split('\n').filter(l => l.trim() !== '');
      if (!lines.length) return;
      const head = lines[0].trim();
      /* WEBVTT 头块与 NOTE / STYLE / REGION 元数据块都不是字幕。
         NOTE 正文里出现「-->」时曾被误当坏时间码，凭空多出 R01 + R02（2026-11-27 修）。 */
      if (/^WEBVTT(?:[\s\uFEFF]|$)/i.test(head) && lines.length === 1) return;
      if (/^(NOTE|STYLE|REGION)\b/i.test(head)) return;
      const ti = lines.findIndex(l => l.includes('-->'));
      if (ti < 0) return;
      const rawTc = lines[ti] || '';
      /* VTT 允许省略小时的短格式（00:01.000），毫秒同样按 1–3 位收（与 SRT 一致）。 */
      const tl = rawTc.match(/^\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})(?:\s.*)?$/);
      const text = stripTags(lines.slice(ti + 1).join('\n'));
      if (!tl) {
        out.push(badCue(out.length + 1, text, rawTc, '时间码无法解析', rawTc, 'TC_PARSE'));
        return;
      }
      const start = tcToMs(tl[1]), end = tcToMs(tl[2]);
      out.push({ index: out.length + 1, start: start, end: end, text: text, rawTc: rawTc.trim(),
        parseError: (isFinite(start) && isFinite(end)) ? '' : '时间码无法解析' });
    });
    return out;
  }

  /* ASS / SSA 的 Dialogue 行是逗号分隔的定长字段，但字段名与顺序由 [Events] 段的
     `Format:` 行声明，不同工具写法不同（Aegisub 默认 10 列、SubStation Alpha v4 用
     Marked 起头、自研脚本可能只声明 5 列）。旧实现把列号写死成 parts[1]/parts[2]/parts[9]，
     于是 `Format: Layer, Start, End, Style, Text` 这种**合法**文件被判「字段不足」，
     一条合法字幕变成 3 个硬错误（复审 2026-11-27 M1）。
     现在按声明的列名定位 Start / End / Text；没有 Format 行才退回 ASS v4+ 默认顺序。 */
  const ASS_DEFAULT_COLS = ['layer', 'start', 'end', 'style', 'name',
    'marginl', 'marginr', 'marginv', 'effect', 'text'];

  function parseASS(text) {
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const out = [];
    let cols = ASS_DEFAULT_COLS;
    /* 是否真的读到过 [Events] 的 Format 行。没有它时不能说「Format 声明了 N 列」——
       用户会去文件里找一行根本不存在的声明（复审 2026-11-27 r5）。 */
    let sawFmt = false;
    src.split('\n').forEach(line => {
      const fmt = line.match(/^\s*Format:\s*(.*)$/i);
      if (fmt) {
        /* [V4+ Styles] 段也有 Format 行（Name, Fontname, Fontsize…），不能拿来当事件列。
           判据不靠 section 归属（有些导出工具会省掉段头），而是必须有 start/end/text 三列——
           样式段的 Format 永远不含这三者，天然被排除。 */
        const names = fmt[1].split(',').map(x => x.trim().toLowerCase());
        if (names.indexOf('start') >= 0 && names.indexOf('end') >= 0 && names.indexOf('text') >= 0) {
          cols = names;
          sawFmt = true;
        }
        return;
      }
      const m = line.match(/^\s*Dialogue:\s*(.*)$/i);
      if (!m) return;
      const parts = m[1].split(',');
      const iS = cols.indexOf('start'), iE = cols.indexOf('end'), iT = cols.indexOf('text');
      const tcS = String(parts[iS] == null ? '' : parts[iS]).trim();
      const tcE = String(parts[iE] == null ? '' : parts[iE]).trim();
      /* ASS 规范要求 Text 是最后一列：正文里允许逗号，靠「一直到行尾」确定边界。
         Format 把 Text 写在中间时，它后面还剩几列，没法判断哪一段属于正文——
         旧实现把后面的列一并并进正文，字数虚高并触发 R07 行宽误报，用户会去改译文
         而不是改文件结构（四审 L-09）。这种行的结论不可信，按格式错误报出、不参与内容判定。 */
      if (iT >= 0 && iT !== cols.length - 1) {
        out.push(badCue(out.length + 1, stripTags(parts.slice(iT).join(',')),
          (tcS || tcE) ? (tcS + ' --> ' + tcE) : line,
          'Format 把 Text 放在第 ' + (iT + 1) + ' 列（共 ' + cols.length +
            ' 列），ASS 规范要求 Text 必须是最后一列，正文与后面的列无法分界',
          line, 'ASS_TEXT_NOT_LAST'));
        return;
      }
      if (parts.length <= iT) {
        /* 残缺行以前直接跳过，整条从报告消失、通过率虚高；
           与 SRT/VTT 的坏时间码一样保留并标 parseError 交给 R02（2026-11-27 修）。
           rawTc 优先回显起止两列，比整行 Dialogue 短得多，报告里才看得清重点；
           rawLine 保留整行，进 --json 供机器用。 */
        out.push(badCue(out.length + 1, stripTags(parts.slice(iT).join(',')),
          (tcS || tcE) ? (tcS + ' --> ' + tcE) : line,
          sawFmt
            ? 'Dialogue 列数与 Format 声明不符：声明 ' + cols.length + ' 列，实际 ' + parts.length +
              ' 列（Text 是第 ' + (iT + 1) + ' 列，这会儿读不到它）' +
              '；若是导出工具省略了尾部空列，请把逗号补齐到 Text 之前'
            : 'Dialogue 列数不足：文件里没有 Format 行，按 ASS v4+ 默认顺序需要 ' + cols.length +
              ' 列，实际 ' + parts.length + ' 列',
          line, sawFmt ? 'ASS_COLS' : 'ASS_NO_FORMAT'));
        return;
      }
      const start = tcToMs(tcS), end = tcToMs(tcE);
      /* Text 是最后一列，正文里出现的逗号属于内容，必须全部并回去。 */
      const body = parts.slice(iT).join(',').replace(/\\N/gi, '\n').replace(/\\n/gi, '\n');
      if (!(isFinite(start) && isFinite(end))) {
        /* 时间码坏掉也要留 rawLine：SRT 路径早就带了，ASS 这条以前走对象字面量漏了它，
           于是 README 承诺的 raw 字段在 ASS 文件上恒为 undefined（复审 2026-11-27 r5）。 */
        out.push(badCue(out.length + 1, stripTags(body), tcS + ' --> ' + tcE,
          '时间码无法解析', line, 'TC_PARSE'));
        return;
      }
      out.push({ index: out.length + 1, start: start, end: end, text: stripTags(body),
        rawTc: (tcS + ' --> ' + tcE), parseError: '' });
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
    /* 不再静默丢弃坏时间码条目：解析阶段已给它们打上 parseError，
       保留下来由 R02 报出，避免坏条从报告消失、通过率虚高（H-3）。 */
    if (!cues.length) {
      /* 空文件与「格式不认识」是两件事：前者该去查导出，后者该去查格式。
         共用一句「请确认文件格式」会把人指向错误方向（三审 L3）。 */
      if (!String(text || '').replace(/^\uFEFF/, '').trim()) {
        throw new Error('文件为空（0 字节或只有空白行），请确认导出是否成功');
      }
      throw new Error('未解析到任何字幕条目，请确认文件格式（SRT / VTT / ASS）');
    }
    cues.sort((a, b) => (a.start || 0) - (b.start || 0));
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
    IT: ['it', 'ita', 'italian'],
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
    /* 纯中文文件名（如「06_中文字名.srt」）切不出 ASCII token，
       若不兜底会回落 EN，把正确的中文标点判成 R09 残留，方向完全相反（H-2）。
       仅在没有任何显式语言码时才启用，不覆盖 S01E03 EN.srt 这类明确标记。 */
    if (!lang && /[\u4e00-\u9fff]/.test(base)) lang = 'ZH';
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
    R15: { type: '字幕格式', level: 'soft', name: '重复词' },
    R16: { type: '中文格式', level: 'hard', name: '中文连续重复' },
    R17: { type: '中文格式', level: 'hard', name: '中文半角标点或省略号写法' },
    R18: { type: '中文格式', level: 'soft', name: '繁简混用' },
    R19: { type: '中文格式', level: 'hard', name: '行首行尾标点禁则' },
    R20: { type: '中文格式', level: 'soft', name: '数值范围写法' }
  };

  /** 术语比对归一化：先做 Unicode NFC，否则「café」的 NFC 与 NFD 两种写法会被判成两个词（M-02）。
      白名单必须覆盖所有 KNOWN_LANGS 的文字系统：旧版只留拉丁字母 + 汉字，
      `norm('안녕')` / `norm('こんにちは')` 都变成空串，而 containsTerm 把空术语当「无条件命中」，
      于是韩语/日语术语表的禁用写法让任意译文都报 R11 hard（六审 A1）。 */
  const NORM_KEEP = /[^a-z0-9'\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0900-\u097f\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff10-\uff19\uff21-\uff3a\uff41-\uff5a ]+/g;
  function norm(s) {
    return String(s == null ? '' : s).normalize('NFC').toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(NORM_KEEP, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  /** 保留大小写的归一化，只用于定名大小写核对 */
  function normCase(s) {
    return String(s == null ? '' : s).normalize('NFC')
      .replace(/[’‘]/g, "'")
      .replace(/\s+/g, ' ').trim();
  }
  function containsTermCase(text, term) {
    const t = normCase(term);
    if (!t) return true;
    return normCase(text).indexOf(t) >= 0;
  }
  function containsTerm(text, term) {
    const t = norm(term);
    /* 只有「原始写入就是空」才是哑条目（无条件命中）；非拉丁脚本被旧白名单抹成空串
       不能再走这条路（六审 A1）。直接按保留大小写的原样子串判断，至少不会误报。 */
    if (!t) {
      const raw = String(term == null ? '' : term).trim();
      return !raw || normCase(text).indexOf(normCase(term)) >= 0;
    }
    return (' ' + norm(text) + ' ').indexOf(' ' + t + ' ') >= 0;
  }

  /* 句首常见词，避免把句子开头的大写词误当人名 */
  const STOP_WORDS = new Set(('sorry no yes yeah hello hi hey wait look well please okay ok thanks thank why what how who where when ' +
    'but and so if then that this it i you he she we they the a an my your his her our their ' +
    'sir ma am mr mrs miss doctor captain boss god oh damn stop come go let do did did you are ' +
    'can could would should will shall may might must not never just still only even also').split(/\s+/));

  /** 编辑距离：短串 O(mn)，用于词形相似度，不让「疑似写作」乱指无关专名 */
  function editDistance(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  /** 元音骨架：音译变体一般保留元音结构（Shen→e、Sherry→e、Sheila→eia）。
      用于排除「只共享词首 she、整体读音并不像」的误指（M-6）。 */
  function vowelSkeleton(w) {
    return String(w || '').replace(/[^aeiou]/g, '');
  }

  /** 最长公共连续子串长度 */
  function commonRun(a, b) {
    let best = 0;
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        let k = 0;
        while (i + k < a.length && j + k < b.length && a.charAt(i + k) === b.charAt(j + k)) k++;
        if (k > best) best = k;
      }
    }
    return best;
  }

  function guessVariant(text, expect) {
    const tokens = String(text || '').match(/\b[A-Z][a-zA-Z'’-]{1,}\b/g) || [];
    const parts = norm(expect).split(' ').filter(Boolean);
    const ex = new Set(parts);
    const bad = [];
    tokens.forEach(t => {
      const low = t.toLowerCase();
      if (t.length < 4) return;                      // 短词多半是冠词 / 姓氏缩写，猜不准就别猜
      if (ex.has(low) || STOP_WORDS.has(low)) return;
      /* 只保留与定名词形足够接近的候选：忽略标点后相等、编辑距离 ≤ 较短词 1/3、
         或共享 ≥3 个连续字母且元音骨架一致（Shen Ruo → Sherry 靠 "She" + 元音 e 成立）。
         加元音骨架是为了挡住 Sheila 这类只共享词首 "She"、读音并不像的误指（M-6）：
         Sheila 元音骨架 eia ≠ Shen 的 e，而 Sherry 的 e 与 Shen 一致。
         不相似时宁可不写「疑似写作 X」，也不误导用户——这是 1.1.1 修掉的乱指词缺陷。 */
      const similar = parts.some(w => {
        if (w.length < 3) return false;
        const cw = w.replace(/[^a-z0-9]/g, '');
        const ct = low.replace(/[^a-z0-9]/g, '');
        if (!cw || !ct) return false;
        if (ct === cw) return true;
        const tol = Math.max(1, Math.floor(Math.min(ct.length, cw.length) / 3));
        if (editDistance(ct, cw) <= tol) return true;
        return commonRun(ct, cw) >= 3 && vowelSkeleton(ct) === vowelSkeleton(cw);
      });
      if (!similar) return;
      if (bad.indexOf(t) < 0) bad.push(t);
    });
    return bad.slice(0, 2).join(' / ');
  }

  /** 取上一条正文：CLI 路径传 cue（字段 text），分析路径传 seg（字段 tgt）。 */
  function prevTextOf(p) {
    if (!p) return '';
    const v = p.text != null ? p.text : (p.tgt != null ? p.tgt : '');
    return String(v || '').trim();
  }

  /**
   * 上一条是否已收句。只有 . ! ? 收尾才算完结；
   * 省略号（… / ...）、逗号、分号、破折号都表示句子尚未说完。
   * 真实字幕里 91/93 的「首字母小写」都是这种续行，按错误报会淹没真问题（2026-11-27 实测）。
   */
  function sentenceClosed(text) {
    const s = String(text || '').trim().replace(/[\u201d\u2019"\u300d\u300f)\]]+$/, '');
    if (!s) return true;
    if (/\u2026$/.test(s)) return false;
    if (/\.\.\.$/.test(s)) return false;
    return /[.!?]$/.test(s);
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
      /* text 是整条译文的完整副本，不随提示语一起截断：note 里的引文为了终端行宽会截到
         40 字左右，若 JSON 也只留截断版，"这条到底写了什么"就只有回源文件一条路
         （四审 L-10 要求 JSON 保留完整引文）。 */
      out.push(Object.assign({ rule: rule, type: r.type, level: r.level, ruleName: r.name, note: note, text: t }, extra || {}));
    };

    /* 解析失败的条目只有一个原因：那一行的格式不对。这里直接短路，只产出 R02。
       旧实现只挡住了 R01，正文非空时 R13/R14 等内容规则照样跑，正文为空时又报「漏译」——
       一条坏行被计两次硬错误、通过率双失真，而「漏译」还会把用户引去改译文（三审 M2）。
       报文原样回显出错行，并给出可照抄的写法；不再拿 NaN 补零后的 0 → 0 去描述原因。 */
    if (cue.parseError) {
      const raw = cue.rawTc ? '「' + cue.rawTc + '」' : '（缺少时间码行）';
      const code = cue.errorCode || 'TC_PARSE';
      push('R02', code === 'TC_PARSE'
        ? `时间码无法解析：${raw}。正确写法是「00:00:01,500 --> 00:00:03,500」：时:分:秒,毫秒，毫秒 1–3 位数字，分与秒不超过 59，时间码行里不能有其它字符（坐标参数需写在时间码之后）。`
        : `${cue.parseError}：${raw}。该条已保留并计入硬错误，请核对原始行。`,
        { code: code });
      return out;
    }

    if (!t) push('R01', '本条无译文，等同整句漏译。');

    if (!(cue.end > cue.start)) {
      /* 与解析失败同在 R02，但原因不同：这里是时间码读得出来、顺序反了或时长为零。
         以前只给了中文句子，CLI 反解不出就按「毫秒位数写错」提示，方向错（四审 M-01）。 */
      push('R02', `起止时间异常：${msToTC(cue.start)} → ${msToTC(cue.end)}。结束时间必须晚于开始时间。`,
        { code: 'TC_ORDER' });
    } else if (dur > 0 && spec.minDur > 0 && dur < spec.minDur) {
      /* minDur 是八个档位都声明、README 承诺可覆盖的阈值，但引擎此前从不读它——
         配置接受后静默失效（六审 A3）。真实语料 1332 条无一短于 500ms，
         补上判据不改变既有基线；只出 soft，短条（强调词、音效字）常是刻意写法。 */
      push('R02', `时长 ${dur}ms，短于档位下限 ${spec.minDur}ms（闪现风险）。`,
        { level: 'soft', code: 'DUR_TOO_SHORT' });
    } else if (dur > spec.maxDur) {
      push('R03', `时长 ${(dur / 1000).toFixed(1)}s，超过档位上限 ${(spec.maxDur / 1000).toFixed(1)}s，建议拆条或压缩。`);
    }

    if (prev && isFinite(prev.end)) {
      if (cue.start < prev.end) {
        push('R04', `与上一条重叠 ${((prev.end - cue.start) / 1000).toFixed(2)}s。`);
      } else if (t && (cue.start - prev.end) > 0 && (cue.start - prev.end) < spec.minGap) {
        /* 无缝相邻是字幕常态，只有「有缝且太窄」才算闪烁风险；按帧数表达便于交付对齐。
           真实素材实测（1332 条影视字幕）：845 次窄间隙里 725 次上一条已收句，
           属不同句子间的正常切换；只有 120 次是同一句被拆成两条、才是真闪烁风险。
           故前者降为 soft 提示，后者保持 hard。 */
        const gap = cue.start - prev.end;
        const fps = fpsOf(spec);
        const sameSentence = !sentenceClosed(prevTextOf(prev));
        push('R05',
          `与上一条间隙仅 ${gap}ms（约 ${framesBetween(gap, fps).toFixed(1)} 帧 @${fps}fps），短于档位下限 ${spec.minGap}ms / ${minGapFrames(spec)} 帧。` +
          (sameSentence ? '同一句被拆成两条，闪烁风险高。' : '上一条已收句，属不同句子间的切换，按项目要求判断即可。'),
          sameSentence ? null : { level: 'soft' });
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
    if (!isZhLang(lang)) {
      const cnPunct = t.match(/[，。；：、！？]/);
      const cnChars = t.match(/[\u4e00-\u9fff]+/g);
      if (cnPunct || cnChars) {
        push('R09', cnPunct
          ? '译文残留中文标点「' + cnPunct[0] + '」，需替换为目标语标点。'
          : '译文残留汉字「' + cnChars[0] + '」，疑似硬字幕串入，须替换为目标语。');
      }
    }

    /* 续行小写是正确写法：上一条没说完（逗号 / 省略号 / 破折号收尾）时，
       本条首字母理应小写。只有上一条已收句却仍小写才是错误（真实素材 93 次里 91 次属续行）。 */
    if (t && /^[a-z]/.test(t) && /^[A-Za-z]{2,}$/.test(normLang(lang)) && sentenceClosed(prevTextOf(prev))) {
      push('R10', '首字母未大写（上一条已收句，本条应起新句）。');
    }

    /* 交付级排版：全角 / 双空格 / 复制粘贴残留的重复词，都是确定性问题，不依赖语义判断 */
    if (/[Ａ-Ｚａ-ｚ０-９]/.test(t)) push('R13', '译文含全角字母或数字，目标语须用半角，平台会按编码错误打回。');
    if (/ {2,}/.test(t)) push('R14', '译文含连续空格，交付前应合并为单个空格。');
    /* 复制粘贴残留的重复词：只判「紧邻重复」，中间允许空白或逗号。
       2026-11-27 独立审查 H-07 给出反证——真实英文素材里 "as good as good radiologists"、
       "smarter and smarter and smarter"、"this, this way"、"that that" 全是合法表达，
       上一轮把分隔符放宽到标点反而扩大了误报面，已收回。
       现在：① 只判单个词或双词专名的紧邻重复；② 任一分词是虚词就豁免（R15_SKIP）；
       ③ 单字母词（I I）一并覆盖；④ 文案改成「请确认」，不再断言是错误。 */
    /* 实际匹配在 findDupRepeat() 里，判据与豁免词见 R15_SKIP 上方的注释。 */
    const dupHit = findDupRepeat(t);
    if (dupHit) {
      /* 跨行重复（词在上一行末、重复在下一行首）会把换行一起带进提示语，
         终端与报告里都会断成两行，看起来像「同词紧邻重复『s」这句没写完。
         显示前统一压成单空格（复审 2026-11-27 实测）。 */
      push('R15', '同词紧邻重复「' + clip(dupHit.replace(/\s+/g, ' '), 24) + '」，请确认是否复制粘贴残留。');
    }

    /* 中文规则组：只在目标语明确为 ZH 时启用。
       判据全部是形式问题，不做错别字 / 内容合规判断——那两类需要语义，明确划在边界外。 */
    if (isZhLang(lang)) {
      const rep = zhRepeat(t);
      if (rep) push('R16', '中文连续重复「' + clip(rep, 12) + '」，除拟声词外应删除多余字。');

      const half = zhHalfPunct(t);
      if (half) push('R17', half === '…'
        ? '省略号应写作「……」（两个 U+2026），单个「…」不合国标 GB/T 15834。'
        : '中文句中的「' + clip(half, 8) + '」为半角写法，按 GB/T 15834 应使用全角标点（省略号须写作「……」）。');

      const mixed = zhMixed(t);
      if (mixed.length) push('R18', '同一条内简体与繁体并现（' + clip(mixed.join('、'), 30) + '），按 GB/T 15834 应统一字形。');

      lines.forEach((line, li) => {
        const l = line.trim();
        if (!l) return;
        if (ZH_HEAD_BAD.test(l)) push('R19', '第 ' + (li + 1) + ' 行以标点「' + l.charAt(0) + '」开头，行首禁则。');
        if (ZH_TAIL_BAD.test(l)) push('R19', '第 ' + (li + 1) + ' 行以标点「' + l.slice(-1) + '」结尾，行尾禁则。');
        /* 同一条内换行后以省略号起头 = 省略号被断成两行，降 soft（见常量注释） */
        if (li > 0 && ZH_HEAD_ELLIPSIS.test(l)) {
          push('R19', '第 ' + (li + 1) + ' 行以省略号开头，省略号不应断开分处两行。', { level: 'soft' });
        }
      });

      const rg = zhRangeDash(t);
      if (rg) {
        const named = rg.dash === '-' ? '半角连字符「-」' : '连接号「' + rg.dash + '」';
        push('R20', '数值范围「' + clip(rg.text, 20) + '」用了' + named + '，GB/T 15835 的写法是浪纹线「～」（如 10%～20%），表格里也可用一字线「—」。');
      }
    }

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
            `「${clip(d.src || d.expect, 20)}」定名为 ${clip(d.expect, 20)}，本条出现禁用写法「${clip(b, 20)}」，跨集必须统一。`,
            { term: d.src, expect: d.expect, found: b, by: 'blacklist' });
          return;
        }

        if (!s || !d.src) return;
        if (norm(s).indexOf(norm(d.src)) < 0) return;
        if (containsTerm(t, d.expect)) {
          /* 大小写也是定名的一部分：定名 Lin Tian、译文写 lin tian，旧逻辑大小写通吃
             会静默判「已采用」（2026-11-27 独立审查 M-01）。此处给 soft，
             因为全大写喊叫、刻意小写风格都可能是设计意图，不该拦交付。 */
          if (!containsTermCase(t, d.expect)) {
            seenTerm[key] = 1;
            push('R11', `「${clip(d.src, 20)}」定名为 ${clip(d.expect, 20)}，本条大小写与定名不一致，跨集必须统一。`,
              { term: d.src, expect: d.expect, by: 'case', level: 'soft' });
          }
          return;
        }
        seenTerm[key] = 1;
        const v = guessVariant(t, d.expect);
        push('R11',
          `「${d.src}」定名为 ${d.expect}，本条未采用该定名${v ? '（疑似写作 ' + v + '）' : ''}，跨集必须统一。`,
          { term: d.src, expect: d.expect, found: v, by: 'source' });
      });
    }

    if (t && s) {
      const ratio = LANG_RATIO[normLang(lang)] || 1.8;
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
    /* parseError / rawTc 必须一路带到配对结果里：
       报告端靠它们区分「时间码这一行不符合格式」与「起止时间异常」。
       1.1.1 的旧实现只搬 start / end / text，标记在这里被丢掉，
       于是 CLI 又退回用 NaN 补零后的 0 描述原因（复审 2026-11-27 H2-01 的真实根因）。 */
    const keep = c => {
      const o = { start: c.start, end: c.end };
      if (c.parseError) {
        o.parseError = c.parseError; o.rawTc = c.rawTc || ''; o.rawLine = c.rawLine || '';
        /* errorCode 也要带过去：显示层按它查短句，漏了就整批退回「时间码解析失败」，
           ASS 的列数/Text 位置问题会被说成毫秒位数写错（五审 M-01 的同一条根因）。 */
        o.errorCode = c.errorCode || 'TC_PARSE';
      }
      return o;
    };
    if (!srcCues || !srcCues.length) return tg.map(c => Object.assign(keep(c), { src: '', tgt: c.text }));
    if (srcCues.length === tg.length) {
      return tg.map((c, i) => Object.assign(keep(c), { src: srcCues[i].text, tgt: c.text }));
    }
    return tg.map(c => {
      let best = null, bd = Infinity;
      srcCues.forEach(s => { const d = Math.abs(s.start - c.start); if (d < bd) { bd = d; best = s; } });
      return Object.assign(keep(c), { src: best && bd <= 1500 ? best.text : '', tgt: c.text });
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
      const segOf = c => {
        const o = { start: c.start, end: c.end, src: c.src, tgt: c.tgt, issues: [] };
        /* 中间层白名单拷贝：新增 cue 级标记必须显式搬运（P-09 已两次踩坑）。
           analyzeItem 会对 seg 重跑 lintCue，缺了这些字段就会把「分秒越界」
           重算成「起止写反」，提示方向完全相反（六审 A2）。 */
        if (c.parseError) {
          o.parseError = c.parseError; o.rawTc = c.rawTc || '';
          o.rawLine = c.rawLine || ''; o.errorCode = c.errorCode || '';
        }
        return o;
      };
      const segs = [segOf(L.c)];
      segs[0].issues = L.issues;
      const nx = linted[k + 1];
      if (nx && !nx.issues.length && !used[nx.i]) {
        used[nx.i] = 1;
        segs.push(segOf(nx.c));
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
     这两块是为了让工具能进真实团队：阈值不再被固定档位锁死，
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
    out.invalidKeys = [];
    if (!overrides) return out;
    Object.keys(overrides).forEach(k => {
      if (k === 'id' || k === 'name' || k === 'meta') return;
      const v = overrides[k];
      if (SPEC_KEYS.indexOf(k) < 0) { out.unknownKeys.push(k); return; }
      /* 数值必须有限且为正；minGap 与 minGapFrames 都允许 0（显式零间隙）。
         旧实现只放行 minGap，minGapFrames:0 被判非法后静默回落成 2 帧，
         与 minGapFrames() 注释「显式 0 是合法值」自相矛盾（六审 A4）。 */
      const zeroOK = k === 'minGap' || k === 'minGapFrames';
      if (typeof v !== 'number' || !isFinite(v) || v < 0 || (!zeroOK && v === 0)) {
        out.invalidKeys.push(k);
        return;
      }
      out[k] = v;
    });
    /* 帧率变了但没显式给间隙时，按原「帧数」重算毫秒。
       注意用 == null 判空：minGap=0 是显式合法值（允许零间隙），不能被当 falsy 重算。 */
    if (overrides.fps != null && overrides.minGap == null && overrides.minGapFrames == null) {
      out.minGap = Math.round(1000 * minGapFrames(out) / out.fps);
    }
    if (overrides.minGapFrames != null && overrides.minGap == null) {
      out.minGap = Math.round(1000 * out.minGapFrames / (out.fps || 25));
    }
    /* 显式 minGap=0 时帧数下限也必须是 0：让 specLine 显示「≥0 帧」与按 0ms 的实际判定一致（M-5）。 */
    if (overrides.minGap === 0 && overrides.minGapFrames == null) out.minGapFrames = 0;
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

  /**
   * 节奏统计：只输出可复现的数字，不评价「节奏好不好」。
   * 不读画面 / 音轨，所以镜头对齐、音画同步这类判断明确不在范围内。
   */
  function rhythmStats(cues) {
    const list = (Array.isArray(cues) ? cues : [])
      .filter(c => c && isFinite(c.start) && isFinite(c.end) && c.end > c.start)
      .slice()
      .sort((a, b) => a.start - b.start);
    const n = list.length;
    const out = {
      cues: n, totalMs: 0, avgDurMs: 0, medianDurMs: 0, minDurMs: 0, maxDurMs: 0,
      under500: 0, under500Ratio: 0, over6000: 0, durStdDevMs: 0,
      gaps: { count: 0, avgMs: 0, minMs: 0, maxMs: 0 },
      maxStreak: 0
    };
    if (!n) return out;

    const durs = list.map(c => c.end - c.start).sort((a, b) => a - b);
    const total = durs.reduce((a, b) => a + b, 0);
    const avg = total / n;
    out.totalMs = total;
    out.avgDurMs = avg;
    out.medianDurMs = n % 2 ? durs[(n - 1) / 2] : (durs[n / 2 - 1] + durs[n / 2]) / 2;
    out.minDurMs = durs[0];
    out.maxDurMs = durs[n - 1];
    out.under500 = durs.filter(d => d < 500).length;
    out.under500Ratio = out.under500 / n;
    out.over6000 = durs.filter(d => d > 6000).length;
    out.durStdDevMs = Math.sqrt(durs.reduce((a, d) => a + (d - avg) * (d - avg), 0) / n);

    const gaps = [];
    let streak = 1, best = 1;
    for (let i = 1; i < n; i++) {
      const g = list[i].start - list[i - 1].end;
      if (g > 0) gaps.push(g);
      if (g < 250) { streak++; best = Math.max(best, streak); }
      else streak = 1;
    }
    out.maxStreak = best;
    if (gaps.length) {
      const gs = gaps.slice().sort((a, b) => a - b);
      out.gaps = {
        count: gs.length,
        avgMs: gs.reduce((a, b) => a + b, 0) / gs.length,
        minMs: gs[0],
        maxMs: gs[gs.length - 1]
      };
    }
    return out;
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
    editDistance: editDistance, commonRun: commonRun, normLang: normLang, isZhLang: isZhLang,
    KNOWN_LANGS: KNOWN_LANGS, LANG_ALIAS: LANG_ALIAS, resolveLang: resolveLang,
    lintCue: lintCue, analyzeItem: analyzeItem, rhythmStats: rhythmStats,
    semanticScan: semanticScan, setSemanticProvider: setSemanticProvider,
    hasSemanticProvider: hasSemanticProvider, runSemantic: runSemantic,
    variantReport: variantReport, summarize: summarize,
    pairCues: pairCues, groupForReview: groupForReview,
    extractNameCandidates: extractNameCandidates
  };
});
