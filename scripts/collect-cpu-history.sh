#!/bin/bash
# =============================================================
# CPU 历史数据批量采集脚本
# 用途：后台拉取 CPU 13 个月历史数据（每月 ~200s，总计 ~40min）
# 运行：nohup bash scripts/collect-cpu-history.sh > logs/cpu-history.log 2>&1 &
# =============================================================

set -e
cd "$(dirname "$0")/.."

export PATH="/Users/huangnavy/.workbuddy/binaries/node/versions/20.18.0/bin:$PATH"

echo "===== CPU 历史数据批量采集 ====="
echo "时间: $(date)"
echo "Node: $(node --version)"

# 生成 13 个月份列表
node -e '
require("dotenv").config();
const c = require("./server/services/collector");
const db = require("./server/database");

async function main() {
  const months = [];
  const now = new Date();
  for (let i = 12; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
  }
  
  console.log("目标月份:", months.join(", "));
  console.log("");
  
  for (const m of months) {
    try {
      const r = await c.collectOne("cpu", m);
      console.log("✅ CPU " + m + ": " + r.inserted + " 条, " + (r.costMs/1000).toFixed(1) + "s");
    } catch(e) {
      console.log("❌ CPU " + m + ": " + e.message.slice(0, 100));
    }
  }
  
  console.log("\n===== 采集完成 =====");
  const cpuMonths = db.getMonths("cpu");
  console.log("CPU 月份数:", cpuMonths.length);
  db.getTotalsByMonth("cpu").forEach(t => {
    console.log("  " + t.month + ": " + Math.round(t.total).toLocaleString() + " 核");
  });
}

main().then(() => process.exit(0)).catch(e => { console.error("FAIL:", e.message); process.exit(1); });
'

echo ""
echo "===== 完成 $(date) ====="
