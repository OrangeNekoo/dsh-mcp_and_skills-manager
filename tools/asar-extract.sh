#!/bin/bash
# 批量从 Electron .asar 中提取指定文档到 .ref/docs/
# 用法: bash tools/asar-extract.sh <内部路径前缀...>
ASAR="/c/Users/ctx13/AppData/Local/Programs/DeepSeek Harness/resources/app.asar"
ROOT="dsh/node_modules/@deepseek-ai/dsh"
OUT=".ref/docs"

for rel in "$@"; do
  src="$ROOT/$rel"
  dst="$OUT/$rel"
  mkdir -p "$(dirname "$dst")"
  if node tools/asar-read.js "$ASAR" get "$src" "$dst" 2>/dev/null; then
    echo "OK   $rel"
  else
    echo "MISS $rel"
  fi
done
