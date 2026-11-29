#!/usr/bin/env bash
# 拉取真实字幕回归素材到 tests/corpus/（该目录已被 .gitignore 排除，不入公开仓库）
#
# 只拉公开仓库里的测试样本，不改动、不再分发。素材版权归原权利人，
# 仅用于本地验证规则在真实字幕上的表现（见 tests/REAL-WORLD.md）。
#
# 幂等 + 校验：文件已存在且 sha256 一致就跳过；不一致会重新下载并复核。
# 上游若改动样本，sha256 不匹配会明确报错——那时需人工确认后更新下表，
# 不要静默接受新内容，否则 REAL-WORLD.md 记的基线数字就失去意义。
#
# 用法：bash tests/fetch-corpus.sh

set -euo pipefail
cd "$(dirname "$0")"
mkdir -p corpus
BASE="https://raw.githubusercontent.com/byroot/pysrt/master/tests/static"

# 文件名|sha256
FILES=(
  "utf-8.srt|1550faa884e8f1204efe679c8b5a1a6fe2f60eec278cb4f22e3ec44f4ccde896"
  "windows-1252.srt|cbbb77ccf62a4e95bb4991af647b9a7eecf59e030478b02c6cec25570910e886"
  "invalid.srt|d16be777fc0bdfb94301eb2f32c45a670375387b7537dd47d0501b124ff51fb9"
  "empty.srt|d0ac71e4aad3ce060b2e736084067dccd82a32f0e76358383c04b31e4d2ce164"
  "no-indexes.srt|0de01282ae7455fe0dd096947062a7c96f37572cbc8bf3af7172baf9b4c3f3dc"
  "bom-utf-8.srt|4a5850a424c075e25e86fbee489561d5869efdb42297ed08ae074238f312e818"
  "capability_tester.srt|1f3b306a522433cffe504e176fb9a955020bcd3e342dc8aec75ff96fe17c5732"
)

sha_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

fail_count=0
for row in "${FILES[@]}"; do
  name="${row%%|*}"
  want="${row##*|}"
  if [ -s "corpus/$name" ] && [ "$(sha_of "corpus/$name")" = "$want" ]; then
    echo "skip  $name（已存在且校验一致）"
    continue
  fi
  curl -fsSL --max-time 30 -o "corpus/$name" "$BASE/$name"
  got="$(sha_of "corpus/$name")"
  if [ "$got" = "$want" ]; then
    echo "ok    $name  $(wc -c < "corpus/$name") B"
  else
    echo "FAIL  $name  校验不匹配（期望 $want，实得 $got）"
    echo "      上游样本可能已变更：确认后更新本脚本的校验值，并重跑 REAL-WORLD.md 的基线"
    fail_count=$((fail_count + 1))
  fi
done

echo
if [ "$fail_count" -gt 0 ]; then
  echo "有 $fail_count 个文件校验失败，基线数据不可直接引用。"
  exit 1
fi
echo "素材已就绪：$(ls corpus | wc -l) 个文件，全部校验通过"
echo "回归命令：node cli.js check tests/corpus/utf-8.srt --spec horizontal --lang FR"
