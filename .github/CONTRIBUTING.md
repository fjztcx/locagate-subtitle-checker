# 贡献指南

## 开发环境

零依赖，Node.js 20+（与 `package.json` 的 `engines` 一致）。克隆后直接跑：

```bash
npm test              # 全部断言，必须全绿
node cli.js --help    # 冒烟
```

不需要 `npm install`（测试只用 Node 内置模块）。

## 改代码的规则

1. **规则引擎只有一个**：`core/index.js`（UMD，Node / 浏览器通用）。CLI 只是外壳，不要在 `cli.js` 里写判定逻辑。
2. **加规则要带三样**：`RULES` 常量、`docs/RULES.md` 判据说明、至少一条单测断言。缺一不合并。
3. **版本号单一来源**：只改 `package.json`，`core/index.js` 从它读，演示页页脚由测试断言兜住。不要手改多处。
4. **阈值集中在 `SPECS`**：项目级覆盖走 `applyOverrides()`，白名单字段在 `SPEC_KEYS`。
5. **语义层只出 `soft`**：任何模型 / 启发式结论都不得计入硬错误。

## 提交前自查

- [ ] `npm test` 全绿
- [ ] 改了规则就同步改了文档与断言
- [ ] 新示例仍是合成文本，不含真实客户素材
- [ ] 中文规则只在 `--lang ZH` 下触发，不污染英文路径

## 提 Issue / PR

用仓库提供的模板。Bug 请附最小可复现的字幕片段（可用合成文本）与实际 / 期望输出。
