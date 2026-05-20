#!/usr/bin/env bash
# =============================================================
# scripts/precommit.sh  —  L0 静态门禁（任务 4.1.x）
#
# 退出码 0 = 全部通过；非 0 = 有问题需修复
# 用法：
#   bash scripts/precommit.sh          # 正常执行
#   bash scripts/precommit.sh --fix    # 尝试自动修复格式问题
# =============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FIX_MODE=false
if [[ "${1:-}" == "--fix" ]]; then
  FIX_MODE=true
fi

PASS=0
FAIL=0

step() {
  echo ""
  echo "=========================================="
  echo "  $1"
  echo "=========================================="
}

pass() {
  echo "  ✅ $1"
  PASS=$((PASS + 1))
}

fail() {
  echo "  ❌ $1"
  FAIL=$((FAIL + 1))
}

# ------ 1. ESLint ------
step "1/4  ESLint 静态检查"
if $FIX_MODE; then
  if npx eslint . --fix --max-warnings 0 2>&1; then
    pass "ESLint (auto-fix applied)"
  else
    fail "ESLint 发现无法自动修复的问题"
  fi
else
  if npx eslint . --max-warnings 0 2>&1; then
    pass "ESLint"
  else
    fail "ESLint 发现问题（运行 bash scripts/precommit.sh --fix 尝试自动修复）"
  fi
fi

# ------ 2. Prettier ------
step "2/4  Prettier 格式检查"
if $FIX_MODE; then
  if npx prettier --write "server/**/*.js" "tests/**/*.js" "client/src/**/*.{js,vue}" "*.js" 2>&1; then
    pass "Prettier (auto-fix applied)"
  else
    fail "Prettier 格式化失败"
  fi
else
  if npx prettier --check "server/**/*.js" "tests/**/*.js" "client/src/**/*.{js,vue}" "*.js" 2>&1; then
    pass "Prettier"
  else
    fail "Prettier 格式不一致（运行 bash scripts/precommit.sh --fix 尝试自动修复）"
  fi
fi

# ------ 3. SQL 拼接扫描 ------
step "3/4  SQL 拼接安全扫描"
# 检测 db 对象上的 prepare / run / exec / get / all 使用模板字符串拼接的情况
# 精确匹配 db.prepare / db.run / db.exec / db.get / db.all（排除 Map.get 等无关调用）
# 排除：已知安全的 DDL 迁移（database.js ALTER TABLE，硬编码白名单）、测试文件
SQL_HITS=$(grep -rn --include="*.js" -E 'db\.(prepare|run|exec|get|all)\s*\(' server/ \
  | grep -E '\$\{' \
  | grep -v 'database\.js.*ALTER TABLE.*ADD COLUMN' \
  | grep -v '\.test\.js' \
  || true)

if [[ -z "$SQL_HITS" ]]; then
  pass "未发现危险的 SQL 拼接"
else
  echo "$SQL_HITS"
  fail "检测到可能的 SQL 拼接注入风险（见上方）"
fi

# ------ 4. 敏感信息泄露检查 ------
step "4/4  敏感信息泄露检查"
SECRET_HITS=$(grep -rn --include="*.js" --include="*.json" --include="*.env*" \
  -iE '(password|secret|api_key|apikey|private_key)\s*[:=]\s*["\x27][^*]' \
  server/ client/src/ \
  | grep -v 'node_modules' \
  | grep -v '\.test\.js' \
  | grep -v '\.example' \
  | grep -v 'SECRET_KEYS' \
  || true)

if [[ -z "$SECRET_HITS" ]]; then
  pass "未发现硬编码敏感信息"
else
  echo "$SECRET_HITS"
  fail "检测到可能的硬编码敏感信息（见上方）"
fi

# ------ 汇总 ------
echo ""
echo "=========================================="
echo "  汇总：✅ $PASS 通过  ❌ $FAIL 失败"
echo "=========================================="

if [[ $FAIL -gt 0 ]]; then
  echo ""
  echo "💡 提示：运行 bash scripts/precommit.sh --fix 可自动修复格式问题"
  exit 1
fi

echo ""
echo "🎉 所有检查通过，可以提交！"
exit 0
