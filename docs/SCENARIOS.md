# 使用场景

这份工具不是给"字幕爱好者"做的，是给**要交片的人**做的。下面七个场景，覆盖从个人译者到工作室的实际用法。

---

## 场景一：短剧出海 · 整季交付前总检

**谁**：本地化负责人 / 制片方的后期统筹
**痛点**：一季 80–100 集、6 种语言，交片前靠人逐条看，看到第 30 集眼睛就散了；平台退回一次，返工要重走翻译、校对、压制全流程。

```bash
# 一次性检查整季某个语种
locagate check ./season01/en -r --spec vertical --lang EN --terms glossary/en.csv --json > qa-en.json

# 六个语种一起跑
for L in en es pt id th ar; do
  locagate check ./season01/$L -r --spec vertical --lang ${L^^} \
    --terms glossary/$L.csv --json > qa-$L.json
done
```

**产出怎么用**：批量模式逐集给出硬错误数、存疑数、通过率，末尾给"有硬错误文件数"。先把通过率低于 90% 的集数挑出来返工，其余做抽检。`qa-*.json` 可以直接喂给 Excel / BI 做交付看板。

---

## 场景二：外包验收 · 拒收要有依据

**谁**：把字幕外包给翻译公司或自由译者的甲方
**痛点**："这里不合适"说不清，来回扯皮；有的译员坚持"我就是这么处理的"，最后只能将就收下。

```bash
locagate check ./delivery/ep01.en.srt \
  --source ./source/ep01.zh.srt \
  --spec netflix_en --lang EN \
  --terms glossary/en.csv
```

**产出怎么用**：每一条都带规则号 + 时间码 + 具体数值（"阅读速度 27.6 字符/秒，高于档位上限 17"）。验收标准从"我觉得不行"变成"R08 有 12 条超限，请按 17 cps 重排"。拒收是可复现的，双方都不需要吵。

---

## 场景三：译者自查 · 交片前先自己过一遍

**谁**：接单的自由译者 / 小团队
**痛点**：交出去的片子被打回，改一遍不挣钱，还影响评级。

```bash
# 装了全局命令后，一句就够
locagate check ep01.en.srt --source ep01.zh.srt --spec vertical --lang EN
```

**建议**：把 `.locagate.json` 放在项目根目录，一次配置好客户的规范，之后每条命令都不用重复写参数。注意**在项目根目录下执行命令**——自动查找的起点是当前工作目录，不是字幕文件所在目录。

```json
{
  "spec": "vertical",
  "terms": "glossary.csv",
  "overrides": { "maxChar": 34, "maxCPS": 16 }
}
```

客户改要求时只改这一个文件，历史项目不受影响。

---

## 场景四：平台送审前的格式合规

**谁**：要往 Netflix / BBC / 各平台投片的内容方
**痛点**：内容没问题，被格式打回——全角字母、双空格、时间轴重叠这些"看着无关紧要"的项，恰恰是审核系统直接拒收的那类。

```bash
locagate check ./final/ep01.en.srt --spec netflix_en --lang EN --json > report.json
```

**关注点**：`R13 全角字母数字`、`R14 连续空格`、`R04 重叠`、`R05 间隙不足`——这四条是平台上最常见的"技术性退回"原因。`locagate specs` 可以查到每个档位的数值与**规范出处链接**，报数时能直接引用。

---

## 场景五：接进 CI · 让不合格的片子进不了发布流程

**谁**：有工程能力的内容平台 / 工作室
**痛点**：质检靠人盯，人一忙就跳过。

```yaml
# .github/workflows/subtitle-qa.yml
- name: Subtitle QA
  run: |
    npx locagate-core check subtitles/ep01.en.srt \
      --source subtitles/ep01.zh.srt \
      --spec vertical --lang EN \
      --terms glossary/en.csv --json > qa.json
```

退出码约定：`0` 无硬错误 / `1` 有硬错误 / `2` 参数或文件错误。有硬错误时流水线直接失败，字幕进不了打包环节。

只想出报告不阻断：

```bash
npx locagate-core check ... --json > qa.json || true
```

---

## 场景六：术语跨集统一

**谁**：长篇漫剧 / 多季短剧的术语统筹
**痛点**："凌天"在第 3 集叫 Lin Tian，第 47 集变成 Ling Tian，观众在评论区吵架。

```bash
# 先校验词表，把哑条目挑出来
locagate glossary glossary/terms.csv

# 再用词表检全季
locagate check ./season01/en -r --terms glossary/terms.csv --lang EN
```

词表格式（CSV / TSV / JSON 都行）：

```csv
源文,定名,禁用写法
凌天,Lin Tian,Ling Tian;LinTian
本座,this lord,my lord
阵法,formation,
```

**注意**：`阵法` 这一条有源文、没有禁用写法——它只能靠**源文对齐**触发，所以必须给 `--source`，只给 `--terms` 是查不出东西的。

真正查不出任何东西的是**源文列也空着**的条目（例如只写 `,Lin Tian,`），`locagate glossary` 会明确提示：

```
LocaGate 提示：1 条只有定名、没有源文也没禁用写法，源文对齐时无法触发，建议补「源文」列
```

看到这条提示就去补源文，否则你以为词表在工作，其实它什么都没查。

---

## 场景七：中文交付轴 / AI 漫剧节奏体检

**谁**：国内短剧、AI 漫剧制作方，交付前要自查中文字幕轴
**痛点**：AI 生成字幕常带连续重复字、半角标点、繁简混用、断句卡在标点上；漫剧快切又容易堆极短条。

```bash
# 中文竖屏短剧：查形式问题
locagate check ep01.zh.srt --spec zh_vertical --lang ZH

# AI 漫剧：更短的字数与单条上限
locagate check ep01.zh.srt --spec manju --lang ZH

# 节奏体检：只看可量化指标
locagate rhythm ep01.zh.srt

# 接 CI：有硬错误就退出 1
locagate check ./subs -r --spec zh_vertical --lang ZH --json > qa.json
```

`rhythm` 的真实输出长这样：

```
LocaGate 节奏统计 1.1.1
文件 manju_demo.zh.srt · 5 条 · 总时长 7.75s

时长  平均 1.55s · 中位 0.95s · 范围 0.70s ~ 4.40s · 标准差 1.43s
短条  少于 0.5s：0 条（0.0%） · 超过 6s：0 条
间隙  4 处 · 平均 0.06s · 最短 0.05s · 最长 0.10s
连续  最长连续对白 5 条（相邻间隙 < 250ms）
```

**产出怎么用**：

- `标准差远大于平均值` → 节奏忽快忽慢，回看是不是把旁白和对白塞进同一条。
- `极短条占比高` → 检查是不是把语气词单独切了一条。
- `最长连续对白覆盖全片` → 没有留白，观众读不完；漫剧可以适当留 2 帧间隙。

**两条必须说清的边界**：

1. `rhythm` **不评价"节奏好不好"**，只给数字。镜头切换、音画同步、配音错配要看画面或音轨，它不做。
2. 中文档位的字数与 CPS 是**经验起点**，国内平台没有公开验收数字。拿到真实规范后用 `.locagate.json` 覆盖，别把经验值当平台标准对客报。

---

## 不适合拿来干什么

| 你可能想用它做 | 实际情况 |
|---|---|
| 判断译文好坏、文采如何 | 不做。只判"确定性错误"。 |
| 直接改字幕 | 不做。只输出问题清单，改不改、怎么改由人决定。 |
| 识别视频里的硬字幕 | 不做。不读视频文件。 |
| 当作翻译工具 | 不做。它检查已有译文。 |
| 自动生成术语表 | 不做。定名是商业决策。 |
| 查错别字、内容合规 | 不做。中文规则只查形式，语义判断误报不可控。 |
| 判断"节奏好不好" | 不做。`rhythm` 只给时间指标，不给结论。 |

如果你的需求落在右列，这套工具帮不上，别浪费时间试。左侧这七件事，它做得比人快、比人稳。
