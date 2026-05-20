#!/usr/bin/env node
/**
 * 云霄 GPU 真实数据采集端到端验证脚本
 *
 * 用途：验证 GPU 适配器的真实 API 分支能否正确拉取数据
 * 运行：node scripts/verify-yunxiao-gpu.js [month]
 * 示例：node scripts/verify-yunxiao-gpu.js 2026-05
 *
 * 不写数据库，仅输出拉取结果的摘要信息。
 */

require('dotenv').config();
const gpuAdapter = require('../server/adapters/gpu');
const cpuAdapter = require('../server/adapters/cpu');
const { yunxiaoHeaders, yunxiaoTimeFmt } = require('../server/adapters/_common');

const month = process.argv[2] || (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
})();

async function verifyAdapter(adapter, label) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  验证 ${label} 适配器 — 月份: ${month}`);
  console.log('='.repeat(60));

  // 1. 检查凭证
  const env = {
    YUNXIAO_API_BASE_URL: process.env.YUNXIAO_API_BASE_URL || 'http://api.yunxiao.vstation.woa.com',
    YUNXIAO_APPKEY: process.env.YUNXIAO_APPKEY || '',
    YUNXIAO_TOKEN: process.env.YUNXIAO_TOKEN || '',
    YUNXIAO_INDUSTRY_DEPT: process.env.YUNXIAO_INDUSTRY_DEPT || '',
    YUNXIAO_SALES_CHANNEL_DEPT: process.env.YUNXIAO_SALES_CHANNEL_DEPT || '',
  };

  if (!env.YUNXIAO_APPKEY || !env.YUNXIAO_TOKEN) {
    console.error('❌ 缺少凭证：请在 .env 中配置 YUNXIAO_APPKEY 和 YUNXIAO_TOKEN');
    return false;
  }
  console.log(`✅ 凭证就绪: appkey=${env.YUNXIAO_APPKEY}`);

  // 2. 显示签名示例
  const headers = yunxiaoHeaders(env);
  console.log(`✅ 签名生成: timestamp=${headers.timestamp}, random=${headers.random}, signature=${headers.signature.slice(0, 12)}...`);

  // 3. 显示时间窗
  const { startTime, endTime } = yunxiaoTimeFmt(month);
  console.log(`✅ 时间窗: ${startTime} ~ ${endTime}`);

  // 4. 调用适配器（mock=false 强制走真实分支）
  console.log(`\n⏳ 正在调用云霄 ${label} API...`);
  const startAt = Date.now();

  try {
    const rows = await adapter.fetchConsumption({ month, env, mock: false });
    const costMs = Date.now() - startAt;

    console.log(`\n✅ ${label} 数据拉取成功！`);
    console.log(`   耗时: ${costMs}ms`);
    console.log(`   记录数: ${rows.length}`);

    if (rows.length === 0) {
      console.log('   ⚠️ 返回 0 条记录，可能是月份无数据或过滤条件过严');
      return true;
    }

    // 5. 数据摘要
    const total = rows.reduce((s, r) => s + (Number(r.value) || 0), 0);
    const customers = new Set(rows.map(r => r.customer)).size;
    console.log(`   总量: ${total.toLocaleString()} ${adapter.unit}`);
    console.log(`   客户数: ${customers}`);

    // 6. TOP 10 客户
    const sorted = [...rows].sort((a, b) => (b.value || 0) - (a.value || 0));
    console.log(`\n   TOP 10 客户:`);
    sorted.slice(0, 10).forEach((r, i) => {
      const pct = total > 0 ? ((r.value / total) * 100).toFixed(1) : '0.0';
      const extra = [];
      if (r.app_id) extra.push(`appId=${r.app_id}`);
      if (r.uin) extra.push(`uin=${r.uin}`);
      if (r.instance_family) extra.push(`family=${r.instance_family}`);
      if (r.region) extra.push(`region=${r.region}`);
      if (r.card_model) extra.push(`card=${r.card_model}`);
      console.log(`   ${String(i + 1).padStart(2)}. ${r.customer.padEnd(20)} ${String(r.value).padStart(8)} ${adapter.unit}  (${pct}%)  ${extra.join(' ')}`);
    });

    // 7. 字段完整性检查
    console.log(`\n   字段完整性:`);
    const sample = sorted[0];
    const fields = ['customer', 'value', 'app_id', 'uin', 'instance_family', 'region', 'source'];
    for (const f of fields) {
      const hasField = sample[f] !== undefined && sample[f] !== null;
      const filledCount = rows.filter(r => r[f] !== undefined && r[f] !== null).length;
      console.log(`   ${hasField ? '✅' : '⚠️'} ${f}: ${filledCount}/${rows.length} 条有值${sample[f] !== undefined ? ` (样例: ${String(sample[f]).slice(0, 40)})` : ''}`);
    }

    // 8. 保存原始数据样本到 tests/fixtures/（仅前 5 条）
    const fs = require('fs');
    const path = require('path');
    const fixtureDir = path.resolve(__dirname, '../tests/fixtures');
    fs.mkdirSync(fixtureDir, { recursive: true });
    const sampleFile = path.join(fixtureDir, `yunxiao-${adapter.id}-sample.json`);
    fs.writeFileSync(sampleFile, JSON.stringify({
      meta: { month, fetchedAt: new Date().toISOString(), count: rows.length, total },
      sample: sorted.slice(0, 5)
    }, null, 2));
    console.log(`\n   📄 样本数据已保存: ${sampleFile}`);

    return true;
  } catch (err) {
    const costMs = Date.now() - startAt;
    console.error(`\n❌ ${label} 数据拉取失败！（耗时 ${costMs}ms）`);
    console.error(`   错误: ${err.message}`);
    if (err.cause) {
      console.error(`   原因: ${err.cause.message}`);
      if (err.cause.response?.data) {
        console.error(`   响应: ${JSON.stringify(err.cause.response.data).slice(0, 500)}`);
      }
    }
    return false;
  }
}

async function main() {
  console.log('ResourceInsight 云霄 API 端到端验证');
  console.log(`时间: ${new Date().toISOString()}`);
  console.log(`目标月份: ${month}`);

  const gpuOk = await verifyAdapter(gpuAdapter, 'GPU');
  const cpuOk = await verifyAdapter(cpuAdapter, 'CPU');

  console.log(`\n${'='.repeat(60)}`);
  console.log('  验证结果汇总');
  console.log('='.repeat(60));
  console.log(`  GPU: ${gpuOk ? '✅ 通过' : '❌ 失败'}`);
  console.log(`  CPU: ${cpuOk ? '✅ 通过' : '❌ 失败'}`);
  console.log('');

  if (gpuOk && cpuOk) {
    console.log('🎉 GPU 和 CPU 真实数据采集均验证通过！');
    console.log('   下一步：将 .env 中 USE_MOCK=false 启用真实模式');
  } else {
    console.log('⚠️ 部分验证未通过，请检查上方错误信息');
  }

  process.exit(gpuOk && cpuOk ? 0 : 1);
}

main();
