<h1 align="center">LocaGate Core</h1>

<p align="center">
  <strong>Translated subtitles are not deliverable subtitles.</strong><br>
  Deterministic QA rules and a zero-dependency CLI for subtitled drama localization.<br>
  <sub>字幕译完，不等于能交付。出海短剧 / 漫剧字幕本地化质检的规则内核</sub>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/locagate-core"><img src="https://img.shields.io/npm/v/locagate-core?color=blue" alt="npm version"></a>
  <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License">
  <img src="https://img.shields.io/badge/dependencies-zero-orange" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/rules-20-blue" alt="20 Rules">
  <img src="https://img.shields.io/badge/node-%3E%3D20-brightgreen" alt="Node >= 20">
</p>

<p align="center">
  <a href="#quick-start"><strong>Quick Start</strong></a> ·
  <a href="#三十秒看懂"><strong>三十秒看懂</strong></a> ·
  <a href="docs/SCENARIOS.md"><strong>使用场景</strong></a> ·
  <a href="docs/RULES.md"><strong>规则手册</strong></a> ·
  <a href="docs/COMPARISON.md"><strong>对比</strong></a> ·
  <a href="#边界请先看清楚"><strong>边界</strong></a>
</p>

<p align="center">
  <sub>
    GitHub <a href="https://github.com/fjztcx/locagate-subtitle-checker">fjztcx/locagate-subtitle-checker</a>
    · npm <a href="https://www.npmjs.com/package/locagate-core">locagate-core</a>
    · Gitee 镜像 <a href="https://gitee.com/location-mastery/locagate-subtitle-checker">location-mastery</a>
  </sub>
</p>

---

## Quick Start

```bash
# 先核对版本（1.1.0 / 1.1.1 都支持）
npx locagate-core --version
# 用你自己的字幕跑检查：路径写在你自己的文件上（1.1.0 / 1.1.1 都支持）
npx locagate-core check ./subs/ep01.en.srt --spec vertical --lang EN
# 跑一遍包内自带的合成示例确认装好了 —— 这条需要 1.1.1+，见下方版本提示
npx locagate-core demo
```

One command, no install, no network, no dependencies. It parses SRT / VTT / ASS / SSA and checks every cue against a spec preset — the problems you can settle by looking.

> **版本提示（重要，先看这个）**：本文描述的是 **1.1.1** 的能力。若 `npx locagate-core --version` 仍显示 **1.1.0**（例如 npm 镜像/缓存尚未同步，或你安装的是旧版），两版能力差异会直接影响交付判定。**首屏中的 `demo` 命令只在 1.1.1 有**：在 1.1.0 下它会打印帮助并退出 2（不是安装坏了）。此刻请先用上面的 `check` 命令，或等 1.1.1 可用后再用 `demo`。
>
> | 能力 | 1.1.0（旧版） | 1.1.1（本文 / 源码） |
> |---|---|---|
> | 规则数 | 15 条（R01–R15） | 20 条（含 R16–R20 中文规则） |
> | 档位 | 7 个 | 9 个（加 `zh_vertical` / `manju`） |
> | `rhythm` 命令 | 无 | 有 |
> | 中文字幕按 1.1.1 规则检查 | 不支持，烂字幕可能"接近通过" | 支持 |
>
> **务必先跑 `npx locagate-core --version` 核对**。若低于 1.1.1，本文涉及中文规则、`rhythm`、两个中文档位的示例与结论**都不适用**，不要据此做交付判定；要么等 1.1.1 发布，要么从本仓库源码 `node cli.js` 直接跑。

It does not translate, it does not read video, and it does not judge literary quality. It only catches what is objectively wrong, so human reviewers can spend their time on what actually needs judgement.

**20 rules · 9 spec presets · SRT/VTT/ASS/SSA · frame-accurate gaps · glossary enforcement · batch mode · rhythm stats · JSON output · CI exit codes · zero runtime dependencies.**

---

## 三十秒看懂

这个例子用包里自带的合成样本，**在任意目录都能跑**（不用先 clone，也不用管 `examples/` 在哪）：

```
$ npx locagate-core demo

LocaGate CLI 1.1.1
文件 demo.en.srt · 竖屏短剧（行业惯例） · EN · 术语表 3 条
规范 单行 38 字 / 17 cps / 2 行 / 25 fps · 间隙 ≥2 帧
结果 5 条字幕 · 硬错误 8 · 存疑 1 · 字幕通过率 20%
[硬] R07 #1 00:00:01,000 第 1 行 42 字符，超过单行上限 38。
[硬] R08 #1 00:00:01,000 阅读速度 21.0 字符/秒，高于档位上限 17，观众跟不上。
[硬] R07 #2 00:00:03,000 第 1 行 49 字符，超过单行上限 38。
[硬] R08 #2 00:00:03,000 阅读速度 19.6 字符/秒，高于档位上限 17，观众跟不上。
[硬] R09 #3 00:00:05,500 译文残留汉字「放肆」，疑似硬字幕串入，须替换为目标语。
[硬] R11 #3 00:00:05,500 「本座」定名为 this lord，本条未采用该定名，跨集必须统一。
[硬] R07 #4 00:00:08,000 第 1 行 40 字符，超过单行上限 38。
[硬] R08 #4 00:00:08,000 阅读速度 20.0 字符/秒，高于档位上限 17，观众跟不上。
[存] R15 #4 00:00:08,000 同词紧邻重复「Lin Tian Lin Tian」，请确认是否复制粘贴残留。
```

每条都带**规则号 + 时间码 + 实测数值**，不是"这里可能有问题"这类没法验收的话。退出码 `1`，CI 直接卡住。

### 中文交付轴（1.1.1 起）

`--lang ZH` 会启用 5 条中文专用规则（R16–R20），并给出两个中文档位：

```bash
npx locagate-core demo zh          # 中文竖屏示例
npx locagate-core demo manju       # AI 漫剧示例
```

（`demo` 会自己把路径解析到包内的 `examples/`，在任何目录都能跑。若你在仓库里想直接点名文件，
`check examples/zh_demo.zh.srt --spec zh_vertical --lang ZH` 也可以——但**只相对仓库根成立**，
在别的目录里请写完整路径或改用 `demo`。）

真实输出（节选；长说明按 90 显示列截断、末尾以 `…` 表示，完整说明在 `--json` 的 `note`）：

```
LocaGate CLI 1.1.1
文件 zh_demo.zh.srt · 中文竖屏短剧（经验起点） · ZH
规范 单行 20 字 / 12 cps / 2 行 / 25 fps · 间隙 ≥2 帧
结果 3 条字幕 · 硬错误 5 · 存疑 2 · 字幕通过率 33.3%
[硬] R07 #1 00:00:01,000 第 1 行 23 字符，超过单行上限 20。
[硬] R16 #1 00:00:01,000 中文连续重复「他他他」，除拟声词外应删除多余字。
[硬] R17 #1 00:00:01,000 中文句中的「,」为半角写法，按 GB/T 15834 应使用全角标点（省略号须写作「……」）。
[存] R18 #1 00:00:01,000 同一条内简体与繁体并现（这/這），按 GB/T 15834 应统一字形。
[硬] R05 #2 00:00:03,550 与上一条间隙仅 50ms（约 1.3 帧 @25fps），短于档位下限 80ms / 2 帧。同一句被拆成两条，闪…
[硬] R19 #2 00:00:03,550 第 1 行以标点「，」开头，行首禁则。
[存] R20 #3 00:00:05,100 数值范围「10%-20%」用了半角连字符「-」，GB/T 15835 的写法是浪纹线「～」（如 10%～20%），…
```

中文规则只查**形式**：重复、标点、字形、数字写法、行首行尾禁则。**不查错别字，也不查内容合规**——那两类需要语义判断，明确划在边界外。

字数与 CPS 标注为**经验起点**，不是平台验收标准：国内平台没有公开字幕数字规范，拿到真实数值后用 `.locagate.json` 覆盖即可。标点与数字写法的出处是 GB/T 15834-2011、GB/T 15835-2011 两项公开国标，`locagate specs` 会打印链接。

`rhythm` 命令只输出可量化的时间指标（平均 / 中位时长、极短条占比、间隙分布、最长连续对白段），不评价"节奏好不好"，也不读画面与音轨。

**它适合谁**

| 适合 | 不适合 |
|---|---|
| 短剧 / 漫剧出海，一季几十集要交片 | 想找个工具帮你改字幕 |
| 外包验收，拒收要有可复现依据 | 想判断译文文采、幽默感、双关梗 |
| 自由译者交片前自查 | 识别烧在画面上的硬字幕（不读视频） |
| 有 CI 的内容平台，要把不合格的片拦住 | 想拿它当翻译工具 |

细节见 [使用场景](docs/SCENARIOS.md)。七个真实流程，每个都给了可直接跑的命令。

---

## 和别的做法比

不粉饰，直接列：

| | 人工逐条看 | 桌面字幕软件的内置检查 | 大模型问答式校对 | LocaGate Core |
|---|---|---|---|---|
| 整季 100 集 | 几乎不可行 | 逐文件手工操作 | 上下文装不下，成本高 | 一条命令出汇总 |
| 结论可复现 | 否，换人就变 | 是 | 否，两次回答可能不同 | 是，纯规则判定 |
| 术语跨集统一 | 靠记忆 | 一般不支持外部词表 | 每次把词表塞进提示词 | 读你的术语表逐条比 |
| 素材是否出本地 | 不出 | 不出 | **会出**（上传服务商） | 不出，零网络请求 |
| 能否接 CI | 不行 | 一般不行 | 不稳定 | 退出码 + JSON |

**为什么不用大模型做这件事**：不可复现、会编数值、有成本、素材出门、输出没法变成"通过/不通过"。大模型该做规则做不了的事——所以 `core` 留了 `setSemanticProvider(fn)` 注入点，但它的结论**只进 `soft` 存疑，永不进硬错误**。

完整对比与已知短板（含误报说明）见 [docs/COMPARISON.md](docs/COMPARISON.md)。

---

> **Scope**：this repository ships the reusable **rule engine + CLI + static demo page** only.
> The full LocaGate workbench (batch revision, review audit trails, team collaboration, roles, delivery reports) is a commercial product and **is not here**.
> No real production subtitles are included — everything under `examples/` is synthetic text written for the demo.
>
> **Known limitations (v1.1.1)**: CLI output — rule notes, fix hints, `--help` — is **Chinese only**; there is no `--output-lang` yet, so an English-only user can read the docs but not the per-issue messages. The five Chinese-specific rules (R16–R20) have only been calibrated on synthetic samples: real Chinese film/TV subtitles could not be obtained for licensing reasons, so their false-positive rate on production material is **not measured**. Treat them as a checklist, not a gate you can trust blindly.

---

## 它解决什么问题

字幕译完不等于能交付。格式、时间轴、术语、漏译、残留字符这些问题，靠人眼逐条看既慢又容易漏。

LocaGate Core 把**确定性的部分**交给规则：解析字幕 → 按规范档位校验 → 输出结构化问题清单。
它不替你判断译文好坏，只把"一眼能判定错的"先挑出来。

## 能力

- 解析 **SRT / VTT / ASS / SSA**；**按内容探测格式**，扩展名只用于识别/过滤，不是白名单。因此 `plain.txt`、无扩展名或扩展名写错的文件，只要内容是合法字幕也会被接受；反过来，扩展名正确但内容不是字幕会报解析失败。
- **20 条确定性规则**（R01–R20），结果带规则号、等级、类型、说明、实测值
- **9 个规范档位**：Netflix 成人 / Netflix 儿童 / BBC 广播·在线 / BBC 竖屏·3 行 / 竖屏短剧 / 竖屏短视频 / 横屏长视频 / 中文竖屏短剧 / AI 漫剧
- **中文交付轴**：`--lang ZH` 启用 R16–R20，查重复、标点、字形、数字写法与禁则，不查错别字与内容合规
- **帧率与帧级间隙**：默认按档位帧率（23.976 / 24 / 25 / 30 等）算帧，间隙按帧数判定；`--fps` 接受任意正数（≤120），不在常用列表里的值会在输出里标注「非标准帧率」
- **术语一致性**：读你自己的术语表（CSV / TSV / JSON），检测未采用定名与禁用写法
- **项目配置**：`.locagate.json` 覆盖任意阈值，不再被固定档位锁死
- **批量检查**：目录递归与 glob，一次跑完整季并给出汇总
- **节奏统计**：`rhythm` 命令输出时长 / 间隙 / 连续对白等可量化指标，不评节奏好坏
- **双语对照**：按时间轴配对源文与译文，检测漏译等信息缺失
- **本地语义初筛**：可解释启发式，只产出 `soft` 存疑，不替代人工判定
- **复核分组**：命中条目 + 下一条无问题条目，便于上下文复核
- **CLI + JSON + 退出码**：可直接接入 CI
- **版本单一来源**：`core` 的版本号取自 `package.json`，不存在三处手改不同步

## 边界（请先看清楚）

| 在本仓库内 | 不在本仓库内 |
|---|---|
| 检查字幕文本 | 翻译字幕 |
| 本地规则判定 | 调用外部大模型 API（仅提供注入接口） |
| 输出问题清单与 JSON | 读取视频文件 / 识别硬字幕 |
| 输出复核分组 | 管理批次流程、人员权限、交付报告 |
| 中文标点 / 字形 / 数字写法 | 判断错别字、文采、内容合规 |

语义层默认是**本地启发式**。若已有模型服务，可用 `C.setSemanticProvider(fn)` 注入：
函数需返回 `{ level: 'soft', note: string, evidence?: string }` 数组；模型结果**只作存疑**，不会产生硬错误。

---

## 快速开始

零运行时依赖，Node.js 20 及以上即可（16 已于 2023 年 EOL，不再声明支持）。不装也行，`npx` 直接跑：

```bash
npx locagate-core --help
npx locagate-core specs
npx locagate-core demo                     # 包内示例，含 --source / --terms 的完整用法
npx locagate-core demo zh                  # 中文竖屏档位
npx locagate-core demo manju               # AI 漫剧档位
```

想当命令长期用，全局装一次：

```bash
npm i -g locagate-core
locagate --help
```

从源码跑用 `node cli.js ...`，无需 `npm install`（只用 Node 内置模块）。
**注意**：不要在仓库根目录用 `npx locagate-core`——本仓库的 `package.json` 名字也是 `locagate-core`，npx 会优先找本地 bin，找不到就报「不是内部或外部命令」。仓库内一律用 `node cli.js`，仓库外用 `npx locagate-core`。

`specs` 命令会列出全部档位的参数与**规范出处链接**，出处以规则引擎内的常量为单一数据源。

### 参数表

| 参数 | 说明 |
|---|---|
| `check <路径…>` | 文件 / 目录 / glob 均可，如 `check ./subs -r "*.srt"` |
| `specs` | 列出全部档位、阈值与出处链接 |
| `glossary <文件>` | 校验并预览外部术语表（CSV / TSV / JSON） |
| `rhythm <文件>` | 节奏统计，只给可量化指标 |
| `demo [en\|zh\|manju]` | 跑包内自带示例（默认 `en`）。示例本来就是有问题的稿子，退出码 `1` 是预期结果 |
| `--source <文件>` | 源语字幕，供术语 / 漏译 / 语义对照；**实际检查 2 个及以上文件时不能只给一个**（单文件目录 + 单个源文仍是一对一，允许）。源文件不存在 / 不可读 / 编码坏会在进入文件循环前报 `E_SOURCE`，不会把错误归到目标文件 |
| `--spec <档位ID>` | 默认 `vertical`，共 9 档。**中文文件名且未指定 `--lang` / `--spec` 时自动切 `zh_vertical`**，JSON 里 `specFallback=true`；显式写 `--spec` 时一律尊重用户选择 |
| `--fps <帧率>` | 覆盖档位帧率：接受任意正数（≤120）。`23.976`（含 `23.98`）/ `24` / `25` / `29.97` / `30` / `48` / `50` / `59.94` / `60` 原样显示，其余值在输出里标注「（非标准帧率）」 |
| `--lang <语种>` | 默认从文件名识别；`ZH` 才启用 R16–R20。**只接受下表中的值**（也接受 `zh-CN` / `pt-BR` 这类带地区的写法）：`AR` `DE` `EN` `ES` `FR` `ID` `IT` `JA` `KO` `MS` `PT` `TH` `VI` `ZH`。拼错会退出 `2` 并给出最接近的合法值——不会静默按非中文跑。`CN` 是国家码，按 `ZH` 处理并提示一次 |
| `--terms <文件>` | 外部术语表 |
| `--config <文件>` | 项目配置，省略时在**当前目录**查找 `.locagate.json` |
| `--encoding <编码>` | 强制输入编码：`utf8` / `gbk` / `gb18030` / `big5` / `utf-16le` / `utf-16be` |
| `--recursive, -r` | 目录递归 |
| `--ignore <规则…>` | 忽略规则，如 `--ignore R10,R14`，可重复写。**只隐藏条目，不改文件级退出码**：内容类硬错误被忽略后退出码可从 `1` 降为 `0`；但文件里还有坏时间码时照样退出 `2`——`--ignore` 不能放行坏文件（要绕开格式错误只能先修文件） |
| `--max-issues <N>` | 终端最多列出 N 条问题，`0` = 不限；默认 200。**单文件与批量都生效**：批量会在汇总表下面列明细（同一文件、同一规则、同一说明的重复项合并成一行并标「同因 N 条」，此时 N 数的是**组**）。完整结果始终在 `--json` 里 |
| `--json` | 输出结构化 JSON |
| `--no-hints` | 关闭使用提示（语种别名、自动切档、demo 说明等）。**不关闭配置非法、编码兜底、未知 ignore 这类警告**；后者始终输出，退出码不受影响 |
| `--allow-fail` | 仅建议用于 `demo` / CI 冒烟：把内容硬错误降为退出码 `0`。格式错误、编码错误、路径不存在仍退出 `2`；**不要用它做交付判定** |
| `--version, -v` | 显示版本 |

### Windows 下 JSON 输出慢？

不是工具慢。同一份 4 万条素材，`cmd` 的 `>` 重定向约 1.6 秒，PowerShell 的 `>` 要约 44 秒——它会把每行拆开再转码（16 MB 文本），耗时全在 shell 上。

```bat
:: 推荐：cmd 重定向
locagate check .\subs -r --json > report.json

:: 或干脆不落盘，直接交给脚本读
node -e "const j=JSON.parse(require('child_process').execFileSync(process.execPath,['cli.js','check','./subs','-r','--json'],{encoding:'utf8',maxBuffer:1<<28}))"
```

PowerShell 用户如果一定要用 `>`，先 `$OutputEncoding` / `[Console]::OutputEncoding` 设成 UTF-8，或者用 `| Out-File -Encoding utf8`。

### 文件编码不对怎么办

报错长这样：

```
LocaGate: ep01.srt 解析失败：编码无法识别（11 处无法解码，约 22.9%）：常见于 GBK /
windows-1252 / 无 BOM 的 UTF-16。请另存为 UTF-8，或用 --encoding 指定（如 --encoding gbk）；
中文字幕加 --lang ZH 也会自动按 GBK 兜底解码。
```

处理顺序：

1. **优先另存为 UTF-8**（带不带 BOM 都行），这是最省事的做法，也是交付方通常要求的格式。
2. 拿不到原文件时用 `--encoding gbk`（简中）/ `--encoding big5`（繁中）/ `--encoding utf-16le` 显式指定；不确定就逐个试，被解码错的文件会继续报同样的错，试对就正常出结论。
3. `--lang ZH` 且文件无 BOM 时，工具会自动尝试 GBK/GB18030 兜底，并在 `--json` 的 `encoding` 字段里告诉你实际用了哪个编码——这个兜底只在中文目标语下启用，英文稿遇到 GBK 会直接判失败，不会"猜着跑"。

**不会发生的事**：解不出来还给你一个通过率。编码失败一律退出码 `2`；判定是「解码后只要出现一个 `U+FFFD` 替换字符就失败」，不再使用「至少 5 个坏字节」的阈值——短句里的 1–3 个坏字节同样会失败。合法的 U+FFFD 文本极罕见；若文本确实需要包含这个字符，当前 CLI 仍会判失败，请先确认源文件是否损坏或用合法字符替代，不要把它当作可通过的编码。

### 作为模块使用

```js
const C = require('./core/index.js');
const fs = require('node:fs');

const src = C.parseSubtitle('demo.zh.srt', fs.readFileSync('examples/demo.zh.srt', 'utf8'));
const tgt = C.parseSubtitle('demo.en.srt', fs.readFileSync('examples/demo.en.srt', 'utf8'));
const pairs = C.pairCues(src, tgt);

const spec = C.specOf('vertical');
const dict = [{ src: '凌天', expect: 'Lin Tian', bad: ['Ling Tian'] }];

pairs.forEach((item, i) => {
  const issues = C.lintCue(item, { spec, dict, lang: 'EN', prev: pairs[i - 1] });
  issues.forEach(x => console.log(x.rule, x.level, x.note));
});
```

浏览器端直接用 `<script src="core/index.js"></script>`，模块会挂到 `window.LocaCore`。浏览器基线是 **ES2015**（Chrome 51+ / Safari 10+ / Firefox 54+）：内核不使用 lookbehind 后行断言这类新语法，因为它们会让老引擎在**解析阶段**整份脚本报错、`LocaCore` 根本来不及定义。

### 接入 CI

CLI 退出码约定（文本与 `--json` 两种输出完全一致）：

| 码 | 含义 | 典型情形 |
|---|---|---|
| `0` | 无硬错误（可能有 soft 存疑） | 干净稿，或只剩"建议人工确认"的项 |
| `1` | 存在硬错误 | 超字数、超 CPS、重叠、漏译、术语漂移 |
| `2` | 参数 / 文件 / 格式 / 编码错误 | 路径不存在、空文件、整份解不出来、**单条时间码或 ASS 字段坏掉**、命令拼错（如 `chek`）、裸跑没给命令 |

`1` 与 `2` 的分界只有一条：**坏的是"译文内容"还是"文件本身"**。单条时间码无法解析属于文件坏了（该条时间、时长全部不可信），所以与整份文件解不出来同码 `2`，不会混进"字幕不合格"。

编码错误也算 `2`：文件解不出来时工具不会给出"通过率 100%"，而是直接判失败——否则 CI 里 `stderr` 一丢，门禁就形同虚设。自动识别 UTF-8（含 BOM）、UTF-16LE/BE；中文场景下无 BOM 的 GBK/GB18030 会自动兜底解码，并在 JSON 的 `summary.encoding` 里回报实际用的编码；其他情况用 `--encoding` 显式指定。

`--json` 的契约：**单文件与批量都带顶层 `ok`**。`ok:true` 表示命令完成了结构校验（仍可能因内容硬错误退出 `1`）；`ok:false` 与退出码 `2` 对应，`error` 在失败时一律是对象，形如 `{"code":"E_CLI","message":"…"}`，成功时为 `null`，不会再出现「空文件是字符串、参数错误是对象、坏时间码没有错误字段」三种形状。参数 / 路径错误、空文件、整份解析失败、编码失败、源文缺失或源文不可读、条目级时间码 / ASS 字段坏掉，都走同一套 `ok:false + error:{code,message}`；其中条目级格式错误仍保留 `summary` 与 `issues[]`（`error.code=E_FORMAT`），方便定位到条号。错误码：`E_CLI`（参数 / 命令）、`E_PATH`（路径）、`E_SOURCE`（`--source` 所指文件）、`E_ENCODING`（编码）、`E_PARSE`（整份解析）、`E_FORMAT`（条目级格式）、`E_BATCH`（批量顶层汇总）、`E_TERMS`（术语表缺失 / 无法解析）。`errorFile` 在源文错误时指向源文，避免把目标文件当替罪羊。`specs` / `glossary` / `rhythm` 的 `--json` 成功也带 `ok:true` 与 `error:null`；`rhythm` 失败使用 `E_PATH` / `E_ENCODING` / `E_PARSE`，`glossary` 术语表问题使用 `E_TERMS`。正常结果的 `summary.formatErrors`（单文件模式下是**坏条条数**，一个数字）、批量模式的 `totals.brokenCount`（整份解析失败的文件数）与 `totals.failedFiles`（与退出码 `2` 对应的文件名清单，含"整份解不出来"和"含坏条"两类，另有 `brokenFiles` / `formatErrorFiles` 两个细分）。**所有以 `Files` 结尾的字段一律是文件名数组**（`failedFiles` / `brokenFiles` / `formatErrorFiles` / `hardFiles`），可以直接 `.includes('x.srt')`；要计数就用 `.length`——不要让同类字段一个数字一个数组，CI 会写出 TypeError。每个文件的条目都带 `ok` / `error`，无论成败都能看出原因；批量 `files[]` 与 `issues[]` 的失败条目同样使用对象形式的 `error`。关于 `tc` 与 `raw`（两件事，别混）：`tc` 是**显示用的时间码**，终端里超过 40 字符会截断，但 `--json` 里是完整值、不截断；`raw` 只在 `--json` 出现，是**解析失败那一行的原文**——SRT/VTT 是时间码行，ASS 是整条 `Dialogue:` 行，所有格式的坏条都带它。

> **`totals.failed`（1.x 兼容字段，新代码别用）**：等于 `failedFiles.length`，即导致退出码 `2` 的文件数。它是 1.1.0 就已发布的字段，为不破坏既有 CI 在 1.1.x 继续保留，**2.0 移除**。新代码请直接用 `failedFiles.length`；不要用 `brokenCount` 代替它——后者只数「整份解不出」，不含条目级坏条文件。

`issues[]` 每一项的字段：`cue`（条目号）、`tc`（时间码，完整）、`rule`（规则号，语义层为 `S-类型`）、`level`（`hard` / `soft`）、`type`（分类）、`note`（一句人话说明）、`text`（**这条译文的完整文本，不截断**）、`raw`（仅解析失败时）、`code`（仅 R02：`TC_PARSE` 时间码读不出 / `TC_ORDER` 起止倒置 / `ASS_COLS` 列数不符 / `ASS_NO_FORMAT` 没有 Format 行 / `ASS_TEXT_NOT_LAST` Text 非末列，CI 可直接按它分类统计）、`term` / `expect` / `by`（仅 R11 相关）。`note` 里引用的原文为了终端行宽会按**显示列**截到 90 列（中文约 45 字），要看全文读 `text`——所以别拿 `note` 做字符串匹配，用 `text`。带长文本的坏条多时 `--json` 会明显变大（`text` 是全文），需要小体积清单就按 `cue` / `rule` 自行裁剪。

```yaml
# .github/workflows/subtitle-qa.yml
- name: Subtitle QA
  run: node cli.js check subtitles/ep01.en.srt --source subtitles/ep01.zh.srt --spec vertical --json > qa-report.json
```

上例在出现硬错误时会让任务失败（退出码 1）。若只想生成报告而不阻断流水线：

```yaml
- name: Subtitle QA (report only)
  run: |
    node cli.js check subtitles/ep01.en.srt --source subtitles/ep01.zh.srt --spec vertical --json > qa-report.json || true
```

注意：`--json` 的结果即使退出码为 1 也会正常写到标准输出，报告可用。

---

## 术语表：让你的译名规则真正生效

R11 有两条独立判据：

1. **禁用写法**：词表里写明「禁用写法」，译文命中即报，**不需要源文文件**
2. **源文对齐**：源文出现该词、译文却没用定名，报术语漂移

示例见 `examples/glossary.csv`：

```csv
源文,定名,禁用写法
凌天,Lin Tian,Ling Tian;LinTian
本座,this lord,my lord
阵法,formation,
```

```bash
locagate check ep01.en.srt --terms examples/glossary.csv
locagate glossary examples/glossary.csv    # 先校验词表本身
```

- 格式：CSV / TSV / JSON（`[{"src","expect","bad"}]` 或 `{"terms":[…]}`）
- 表头可选，中英文都认（`源文 / 定名 / 禁用写法`、`src / expect / bad`）
- `#` 开头为注释行；同源文同定名的多行会合并禁用写法
- 不给 `--terms` 时 R11 不产生任何结论——**不猜**

## 项目配置：阈值不再写死在档位里

把 `.locagate.json` 放在项目根目录，**并在该目录下执行命令**，配置会被自动加载。也可用 `--config` 显式指定：

```json
{
  "spec": "vertical",
  "terms": "glossary.csv",
  "recursive": true,
  "overrides": { "maxChar": 34, "maxCPS": 16, "minGapFrames": 3 },
  "ignore": ["R10"],
  "specs": { "shorts": { "maxChar": 28 } }
}
```

- 优先级：**命令行 > 配置文件 > 档位默认**
- 自动查找的起点是**当前工作目录**，不是字幕文件所在目录。在项目根目录下执行 `locagate check ./subs -r` 才会加载；从别处用绝对路径调用（`locagate check /data/proj/subs`）不会加载，此时请加 `--config /data/proj/.locagate.json`
- 可覆盖 `maxChar / maxLines / maxCPS / minDur / maxDur / minGap / fps / minGapFrames`
- 字段名写错会明确提示，不会静默忽略
- 配置里的相对路径相对**配置文件所在目录**解析，项目搬家不用改

## 批量检查：整季一次跑完

```bash
locagate check ./subs                      # 只扫当前层
locagate check ./subs -r                   # 递归
locagate check "./subs/**/*.srt"           # glob
locagate check ./subs -r --json > qa.json  # 结构化汇总
```

批量模式逐片给出硬错误数、存疑数、通过率，末尾给合计与「有硬错误文件数」。任一文件存在硬错误，退出码即为 `1`，可直接卡住 CI；有文件解不出来（编码 / 结构坏）或含坏条（时间码 / `Dialogue` 列数不对）则为 `2`。`--json` 的 `issues[]` 里每个文件都带 `ok` / `error` / `cues` / `hard` / `soft`，`totals.failedFiles` 直接点名所有需要修文件的文件名——它和退出码 `2` 一一对应，不会是"退出码说坏了、清单却是空的"。**目录 / glob / 多路径始终输出批量形状（`mode=batch` + `totals`），即使只匹配到一个文件；只有显式单个文件路径才返回单文件形状。**

---

## 规则一览

| 规则 | 类型 | 等级 | 含义 |
|---|---|---|---|
| R01 | 漏译 | hard | 空译文 |
| R02 | 时间轴错误 | hard | 起止时间异常 / 时间码无法解析 |
| R03 | 时间轴错误 | hard | 时长超上限 |
| R04 | 时间轴错误 | hard | 与上一条重叠 |
| R05 | 时间轴错误 | hard | 条间帧间隙不足 |
| R06 | 字幕格式 | hard | 行数超限 |
| R07 | 字幕格式 | hard | 单行字数超限 |
| R08 | 时间轴错误 | hard | 阅读速度超限 |
| R09 | 字幕格式 | hard | 残留中文标点或汉字 |
| R10 | 字幕格式 | soft | 行首未大写 |
| R11 | 术语漂移 | hard | 未采用定名 |
| R12 | 漏译 | soft | 疑似信息缺失 |
| R13 | 字幕格式 | hard | 全角字母数字 |
| R14 | 字幕格式 | soft | 连续空格 |
| R15 | 字幕格式 | soft | 同词紧邻重复（虚词与强调副词豁免） |
| R16 | 中文格式 | hard | 中文连续重复（单字三连及以上） |
| R17 | 中文格式 | hard | 中文半角标点或省略号写法 |
| R18 | 中文格式 | soft | 繁简混用 |
| R19 | 中文格式 | hard | 行首禁则 / 行尾禁则（仅标号前半） |
| R20 | 中文格式 | soft | 数值范围写法 |

`hard` 来自确定性规则，`soft` 仅表示"建议人工确认"。R09 仅在目标语不是中文时生效——中文译文本来就应使用中文标点。R16–R20 仅在 `--lang ZH` 时启用。

**每条规则的精确判据、默认阈值、常见成因、修法、能否关闭 → [docs/RULES.md](docs/RULES.md)**

## 规范档位

| ID | 名称 | 字符/行 | 行数 | CPS | 帧率 | 间隙 |
|---|---|---|---|---|---|---|
| `netflix_en` | Netflix 英语 · 成人 | 42 | 2 | 20 | 24 | ≥2 帧 |
| `netflix_kids` | Netflix 英语 · 儿童 | 42 | 2 | 17 | 24 | ≥2 帧 |
| `bbc` | BBC 广播 / 在线 | 37 | 2 | 17 | 25 | ≥3 帧 |
| `bbc_vertical` | BBC 竖屏 · 3 行 | 37 | 3 | 17 | 25 | ≥3 帧 |
| `vertical` | 竖屏短剧（行业惯例） | 38 | 2 | 17 | 25 | ≥2 帧 |
| `shorts` | 竖屏短视频（行业惯例） | 32 | 2 | 16 | 25 | ≥2 帧 |
| `horizontal` | 横屏长视频（行业惯例） | 42 | 2 | 18 | 25 | ≥2 帧 |
| `zh_vertical` | 中文竖屏短剧（经验起点） | 20 | 2 | 12 | 25 | ≥2 帧 |
| `manju` | AI 漫剧（经验起点） | 18 | 2 | 13 | 25 | ≥2 帧 |

来源与适用说明以 `node cli.js specs` 输出为准。标注"行业惯例"或"经验起点"的档位不是平台官方规范，请按项目实际要求调整。

> CPS 口径说明：当前实现**计入空格**。部分平台的规范未明确是否计入空格，报数时请注明口径。
> 用 `netflix_en` 检查快节奏演讲字幕会产生较多 R08 临界命中，这是档位与内容类型不匹配，不是规则故障。

---

## 在线演示

仓库根目录的 `index.html` 是可交互的静态演示页，直接双击打开即可（无需服务端、零外链）。
演示页直接调用 `core/index.js`，内置合成示例。

**GitHub Pages 目前没有开启**（2026-11-27 用 GitHub API 核实 `has_pages: false`），所以
`https://fjztcx.github.io/locagate-subtitle-checker/` 现在打开是 404。要在线访问，请在
Settings → Pages 里把源设为 `main` 根目录后再指向该地址；在那之前请按"下载仓库 → 双击
`index.html`"的方式用。

## 测试

```bash
npm test
```

等价于 `npm run test:syntax && node tests/core.test.js && node tests/cli.test.js && node scripts/prepublish-check.js --self-test`。当前 **368 项断言**全部通过（core 149 + CLI 219），另有 `node --check` 语法门禁与 32 条发布自检样本（路径检测 8 正例 / 8 反例，文件名黑名单 11 正例 / 5 反例），外加一个真实写入磁盘的探针文件。`npm test` 是 hermetic 的：目录里留一张含本机路径的草稿不会让它变红，这类发布卫生问题由 `npm run check:publish` 负责并点名文件。
真实字幕回归另见 `tests/REAL-WORLD.md`（1332 条影视字幕，素材需 `bash tests/fetch-corpus.sh` 自行拉取）。
测试只用 Node 内置模块，不需安装依赖，也不读取任何网络素材。

## 目录结构

```
core/index.js              规则引擎（UMD：Node / 浏览器通用）
cli.js                     命令行入口
docs/
  RULES.md                 规则手册：判据、阈值、成因、修法
  SCENARIOS.md             七个使用场景与可直接跑的命令
  COMPARISON.md            与人工/桌面软件/大模型的对比与已知短板
tests/                     自包含单元测试与 CLI 冒烟
examples/                  合成示例字幕（非真实作品台词）
  glossary.csv             外部术语表示例
  locagate.config.json     项目配置示例
index.html                 静态演示页（GitHub Pages / Gitee Pages 均可）
CHANGELOG.md               版本变更记录
```

## 仓库与在线演示

- 主仓库（GitHub）：`https://github.com/fjztcx/locagate-subtitle-checker`
- 镜像（Gitee）：`https://gitee.com/location-mastery/locagate-subtitle-checker`
- npm 包名为 `locagate-core`，与仓库名不同是刻意区分：仓库名面向搜索，包名面向 `require()`。
- 演示页：`index.html` 直接调用 `core/index.js`，零外链、无需服务端，`.nojekyll` 已就位。
  **GitHub Pages 尚未开启**（2026-11-27 核实），因此没有可访问的在线演示地址；不要指向一个必然 404 的链接。

## 联系

- 问题与功能建议：仓库 Issues（公开，便于其他人检索）
- 讨论与用法提问：仓库 Discussions
- 邮件：xq_rain@sina.com

## 许可

MIT © 2026 LocaGate Contributors
