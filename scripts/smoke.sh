#!/usr/bin/env bash
# ============================================================================
# ResourceInsight 部署冒烟脚本（任务 5.2.1）
# 调用 design.md §11.3 的 3 条核心 curl，全部 200 才算通过
# 用法：
#   bash scripts/smoke.sh [host:port]
#   默认 host = localhost:3100
# ============================================================================
set -euo pipefail

HOST="${1:-localhost:3100}"
BASE="http://${HOST}"
PASS=0
FAIL=0
RED='\033[0;31m'; GREEN='\033[0;32m'; NC='\033[0m'

assert_200() {
  local name="$1"
  local url="$2"
  local extra_check="${3:-}"  # 可选 grep 关键字

  printf "  [%s] %s ... " "$name" "$url"
  local body status
  body="$(curl -sS -o /tmp/ri_smoke_body -w '%{http_code}' "$url" || true)"
  status="$body"

  if [[ "$status" != "200" ]]; then
    printf "${RED}FAIL${NC} (status=%s)\n" "$status"
    cat /tmp/ri_smoke_body 2>/dev/null | head -c 200; echo
    FAIL=$((FAIL + 1))
    return
  fi

  if [[ -n "$extra_check" ]] && ! grep -q "$extra_check" /tmp/ri_smoke_body; then
    printf "${RED}FAIL${NC} (missing key: %s)\n" "$extra_check"
    FAIL=$((FAIL + 1))
    return
  fi

  printf "${GREEN}OK${NC}\n"
  PASS=$((PASS + 1))
}

echo "==> ResourceInsight smoke test against ${BASE}"
echo

# 1. 健康检查
assert_200 "health" "${BASE}/api/health" '"ok":true'

# 2. 产品列表（应返回 7 个产品）
assert_200 "products" "${BASE}/api/products" '"id":"gpu"'

# 3. GPU 概览（必须有 month 字段）
assert_200 "overview-gpu" "${BASE}/api/overview/gpu" '"month"'

echo
echo "==> Result: PASS=${PASS}  FAIL=${FAIL}"

if [[ "$FAIL" -ne 0 ]]; then
  exit 1
fi
echo "  All smoke tests passed."
exit 0
