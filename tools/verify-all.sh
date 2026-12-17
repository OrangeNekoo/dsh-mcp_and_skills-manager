#!/usr/bin/env bash
# 一次性跑完插件的全部自检：语法、词条、主题 token、Host 路由冒烟、客户端深度渲染。
set -u
cd "$(dirname "$0")/.." || exit 1

fail=0
step() {
  local name="$1"; shift
  printf '\n=== %s ===\n' "$name"
  if "$@"; then
    echo "[PASS] $name"
  else
    echo "[FAIL] $name"
    fail=1
  fi
}

LIB=packages/dsh-mcp-skills-manager/lib

step "Git repository bundle manifest" node tools/git-bundle-test.mjs
step "syntax index.js" node --check "$LIB/index.js"
step "syntax client.js" node --check "$LIB/client.js"
step "syntax patch-yaml.js" node --check "$LIB/patch-yaml.js"
step "i18n parity" node tools/check-dict.mjs
step "theme tokens" node tools/check-tokens3.mjs
step "host route smoke" node tools/smoke.mjs
step "client deep render" node tools/deep-render.mjs
step "scope dispatch" node tools/scope-test.mjs
step "cross project isolation" node tools/crossproject-test.mjs
step "project inheritance and tool restriction" node tools/inheritance-test.mjs
step "DSH 0.3 rc.2 compatibility" node tools/upgrade-rc2-test.mjs

printf '\n'
if [ "$fail" -eq 0 ]; then
  echo "ALL CHECKS PASSED"
else
  echo "SOME CHECKS FAILED"
fi
exit "$fail"
