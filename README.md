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
  <img src="https://img.shields.io/badge/rules-15-blue" alt="15 Rules">
  <img src="https://img.shields.io/badge/node-%3E%3D16-brightgreen" alt="Node >= 16">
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
npx locagate-core check subtitles.en.srt --source subtitles.zh.srt --spec vertical --lang EN
```

One command, no install, no network, no dependencies. It parses SRT / VTT / ASS / SSA and checks every cue against a spec preset — the problems you can settle by looking.

It does not translate, it does not read video, and it does not judge literary quality. It only catches what is objectively wrong, so human reviewers can spend their time on what actually needs judgement.

**15 rules · 7 spec presets · SRT/VTT/ASS/SSA · frame-accurate gaps · glossary enforcement · batch mode · JSON output · CI exit codes · zero runtime dependencies.**

---

## 三十秒看懂

这个例子用仓库里的合成样本，复制就能跑（`examples/` 下三个文件）：

```
$ npx locagate-core check examples/demo.en.srt --source examples/demo.zh.srt \
    --spec vertical --lang EN --terms examples/glossary.csv

LocaGate CLI 1.1.0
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
[存] R15 #4 00:00:08,000 疑似重复词「Lin Tian」，多为复制粘贴残留。
```

每条都带**规则号 + 时间码 + 实测数值**，不是"这里可能有问题"这类没法验收的话。退出码 `1`，CI 直接卡住。

**它适合谁**

| 适合 | 不适合 |
|---|---|
| 短剧 / 漫剧出海，一季几十集要交片 | 想找个工具帮你改字幕 |
| 外包验收，拒收要有可复现依据 | 想判断译文文采、幽默感、双关梗 |
| 自由译者交片前自查 | 识别烧在画面上的硬字幕（不读视频） |
| 有 CI 的内容平台，要把不合格的片拦住 | 想拿它当翻译工具 |

细节见 [使用场景](docs/SCENARIOS.md)。六个真实流程，每个都给了可直接跑的命令。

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

---

## 它解决什么问题

字幕译完不等于能交付。格式、时间轴、术语、漏译、残留字符这些问题，靠人眼逐条看既慢又容易漏。

LocaGate Core 把**确定性的部分**交给规则：解析字幕 → 按规范档位校验 → 输出结构化问题清单。
它不替你判断译文好坏，只把"一眼能判定错的"先挑出来。

## 能力

- 解析 **SRT / VTT / ASS / SSA**（按扩展名与内容自动识别，未知扩展名按内容猜）
- **15 条确定性规则**（R01–R15），结果带规则号、等级、类型、说明、实测值
- **7 个规范档位**：Netflix 成人 / Netflix 儿童 / BBC 广播·在线 / BBC 竖屏·3 行 / 竖屏短剧 / 竖屏短视频 / 横屏长视频
- **帧率与帧级间隙**：支持 23.976 / 24 / 25 / 30 fps，间隙按帧数判定
- **术语一致性**：读你自己的术语表（CSV / TSV / JSON），检测未采用定名与禁用写法
- **项目配置**：`.locagate.json` 覆盖任意阈值，不再被 7 个档位锁死
- **批量检查**：目录递归与 glob，一次跑完整季并给出汇总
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

语义层默认是**本地启发式**。若已有模型服务，可用 `C.setSemanticProvider(fn)` 注入：
函数需返回 `{ level: 'soft', note: string, evidence?: string }` 数组；模型结果**只作存疑**，不会产生硬错误。

---

## 快速开始

零运行时依赖，Node.js 16 及以上即可。不装也行，`npx` 直接跑：

```bash
npx locagate-core --help
npx locagate-core specs
npx locagate-core check examples/demo.en.srt --source examples/demo.zh.srt --spec vertical --lang EN
```

想当命令长期用，全局装一次：

```bash
npm i -g locagate-core
locagate --help
```

从源码跑也一样，`node cli.js` 与 `npx locagate-core` 是同一份代码，无需 `npm install`（测试只用 Node 内置模块）。

`specs` 命令会列出全部档位的参数与**规范出处链接**，出处以规则引擎内的常量为单一数据源。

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

浏览器端直接用 `<script src="core/index.js"></script>`，模块会挂到 `window.LocaCore`。

### 接入 CI

CLI 退出码约定：`0` = 无硬错误，`1` = 有硬错误，`2` = 参数 / 文件错误。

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

批量模式逐片给出硬错误数、存疑数、通过率，末尾给合计与「有硬错误文件数」。任一文件存在硬错误，退出码即为 `1`，可直接卡住 CI。

---

## 规则一览

| 规则 | 类型 | 等级 | 含义 |
|---|---|---|---|
| R01 | 漏译 | hard | 空译文 |
| R02 | 时间轴错误 | hard | 起止时间异常 |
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
| R15 | 字幕格式 | soft | 重复词 |

`hard` 来自确定性规则，`soft` 仅表示"建议人工确认"。R09 仅在目标语不是中文时生效——中文译文本来就应使用中文标点。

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

来源与适用说明以 `node cli.js specs` 输出为准。标注"行业惯例"的档位不是官方规范，请按项目实际要求调整。

> CPS 口径说明：当前实现**计入空格**。部分平台的规范未明确是否计入空格，报数时请注明口径。
> 用 `netflix_en` 检查快节奏演讲字幕会产生较多 R08 临界命中，这是档位与内容类型不匹配，不是规则故障。

---

## 在线演示

仓库根目录的 `index.html` 是可交互的静态演示页，直接双击打开即可（无需服务端、零外链）。
仓库已开启 GitHub Pages 时，也可访问 `https://fjztcx.github.io/locagate-subtitle-checker/`。
演示页直接调用 `core/index.js`，内置合成示例。

## 测试

```bash
npm test
```

等价于 `node tests/core.test.js && node tests/cli.test.js`。当前 107 项断言全部通过。
测试只用 Node 内置模块，不需安装依赖，也不读取任何网络素材。

## 目录结构

```
core/index.js              规则引擎（UMD：Node / 浏览器通用）
core/data.js               演示数据（合成项目/术语/条目）
cli.js                     命令行入口
docs/
  RULES.md                 规则手册：判据、阈值、成因、修法
  SCENARIOS.md             六个使用场景与可直接跑的命令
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
- 演示页托管在 GitHub Pages：`index.html` 直接调用 `core/index.js`，零外链、无需服务端。`.nojekyll` 已就位。

## 联系

- 问题与功能建议：仓库 Issues（公开，便于其他人检索）
- 讨论与用法提问：仓库 Discussions
- 邮件：xq_rain@sina.com

## 许可

MIT © 2026 LocaGate Contributors
