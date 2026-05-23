/**
 * GPU 资源消耗适配器（CRP 优先 → 云霄 OpenAPI 兜底 → mock）
 *
 * 数据源优先级：
 *   1. CRP crp.woa.com（计费用量/实新值，最准确的存量数据）
 *      - API: getHistoricalScaleMonthlySliceTable
 *      - 直接返回 GPU 卡数（无需从实例台数换算）
 *      - 通过 Puppeteer 浏览器 fetch，SmartGate/IOA 自动 mTLS 认证
 *   2. 云霄 OpenAPI（top-active 活跃量，作为降级兜底）
 *      - 注意：top-active 返回"活跃使用量"，仅为 CRP 存量的 ~25%
 *      - 需要从 vmCpu/count 推算 GPU 卡数
 *   3. mock（开发/演示模式）
 *
 * 客户过滤（与 yunxiao-agent 统一）：
 *   - 白名单过滤：edu-dept2 客户清单（isEduDept2Customer）
 *   - 黑名单过滤：customer-blacklist.json（isBlacklistedCustomer）
 *   - 客户名归一化：CUSTOMER_MERGE_MAP（作业帮系、好未来系）
 *
 * 关联：yunxiao-agent/server/crpClient.js#queryGpuByCustomer
 */
const axios = require('axios');
const {
  generateMockConsumption,
  yunxiaoHeaders,
  yunxiaoTimeFmt,
  yunxiaoIndustryFilter,
  mapInsightItem,
  aggregateByCustomer,
  gpuCardModelOf,
  isEduDept2Customer,
  isBlacklistedCustomer
} = require('./_common');

const gpuCardMapping = require('../config/gpu-card-mapping.json');

const PRODUCT_ID = 'gpu';

/**
 * 通过 vmCpu/count（平均每台核数）+ 机型族 推算每台 GPU 卡数
 * 用于云霄 top-active 兜底路径
 */
function estimateGpuCardsPerInstance(family, avgCpu) {
  if (!family) return 1;
  const lookup = gpuCardMapping?.cpuToGpuLookup?.[family];
  if (lookup) {
    const cpuKeys = Object.keys(lookup)
      .map(Number)
      .sort((a, b) => a - b);
    let best = cpuKeys[0];
    let bestDist = Math.abs(avgCpu - best);
    for (const k of cpuKeys) {
      const dist = Math.abs(avgCpu - k);
      if (dist < bestDist) {
        bestDist = dist;
        best = k;
      }
    }
    return lookup[String(best)] || 1;
  }
  if (
    family.startsWith('HCCPNV') ||
    family.startsWith('HCCPD') ||
    family.startsWith('HCCPH') ||
    family.startsWith('HCCPK')
  ) {
    return 8;
  }
  const gpuCatalog = require('../config/gpu-instance-catalog.json');
  const cards = gpuCatalog?.cards || [];
  for (const card of cards) {
    for (const spec of card.specs || []) {
      if (
        spec.instanceType &&
        spec.instanceType.startsWith(family + '.') &&
        spec.cardCount !== null &&
        spec.cardCount !== undefined
      ) {
        return spec.cardCount;
      }
    }
  }
  return 1;
}

/**
 * 尝试通过 CRP 获取 GPU 数据
 * @param {string} month - 月份 "YYYY-MM"
 * @returns {Promise<Array|null>} 成功返回客户消耗数组，失败返回 null
 */
async function fetchFromCRP(month) {
  try {
    // 测试环境或显式禁用 CRP 时跳过
    if (process.env.VITEST || process.env.CRP_ENABLED === 'false') {
      return null;
    }
    const crpClient = require('../crp/crpClient');
    const browserStatus = crpClient.checkBrowserAvailable();
    if (!browserStatus.available) {
      console.log(`[GPU-CRP] 浏览器不可用: ${browserStatus.reason}，跳过 CRP`);
      return null;
    }

    console.log(`[GPU-CRP] 通过 CRP 获取 GPU 数据: ${month}`);
    const result = await crpClient.queryGpuByCustomer({
      startYearMonth: month,
      endYearMonth: month
    });

    if (!result || !result.data || !Array.isArray(result.data)) {
      console.log('[GPU-CRP] CRP 返回数据为空');
      return null;
    }

    // 提取指定月份的客户数据
    const customerList = crpClient.extractMonthData(result.data, month);
    if (customerList.length === 0) {
      console.log(`[GPU-CRP] ${month} 无客户数据`);
      return null;
    }

    // 应用白名单 + 黑名单过滤
    const filtered = customerList.filter((r) => isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer));

    console.log(`[GPU-CRP] ✅ CRP 数据获取成功: ${customerList.length} 客户 → 过滤后 ${filtered.length} 客户`);

    // 转换为标准适配器输出格式
    return filtered.map((r) => ({
      customer: r.customer,
      value: r.value,
      app_id: null,
      uin: null,
      instance_family: null,
      region: null,
      source: 'crp'
    }));
  } catch (err) {
    console.error(`[GPU-CRP] CRP 获取失败: ${err.message}`);
    return null;
  }
}

/**
 * 通过云霄 OpenAPI 获取 GPU 数据（降级路径）
 * @param {string} month
 * @param {object} env
 * @returns {Promise<Array>}
 */
async function fetchFromYunxiao(month, env) {
  console.log(`[GPU-Yunxiao] 降级到云霄 top-active API: ${month}`);
  const { startTime, endTime } = yunxiaoTimeFmt(month);
  const { industryDept, salesChannelDept } = yunxiaoIndustryFilter(env, PRODUCT_ID);

  const all = [];
  let nextToken = '';
  let pageCount = 0;
  const MAX_PAGES = 50;

  do {
    const requestBody = {
      startTime,
      endTime,
      region: [],
      zone: [],
      instanceFamily: [],
      instanceType: [],
      deviceClass: [],
      pool: [],
      appId: [],
      uin: [],
      cvmPayMode: [],
      instanceCategory: 'GPU',
      industryDept,
      salesChannelDept,
      limit: 1000,
      nextToken
    };

    let resp;
    try {
      resp = await axios.post(`${env.YUNXIAO_API_BASE_URL}/insight/user-activity/top-active`, requestBody, {
        headers: yunxiaoHeaders(env),
        timeout: 30000
      });
    } catch (err) {
      const detail = err.response?.data ? JSON.stringify(err.response.data).slice(0, 500) : err.message;
      throw new Error(`yunxiao GPU api failed (HTTP): ${err.response?.status || 'NETWORK'} ${detail}`, {
        cause: err
      });
    }

    const data = resp.data;
    if (!data || data.success === false) {
      const code = data?.code || 'unknown';
      const msg = data?.message || data?.errorDetail || 'no message';
      throw new Error(`yunxiao GPU api failed (BIZ): ${code} ${msg}`);
    }

    const payload = data.data || data;
    const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.list) ? payload.list : [];
    all.push(...list);
    nextToken = payload?.nextToken || '';
    pageCount++;
  } while (nextToken && pageCount < MAX_PAGES);

  // 字段映射 + GPU 卡数换算 + 白名单 + 黑名单过滤 + 客户聚合
  // ⚠️ 过滤掉 EKS 容器实例：EKS 的 count 是 Pod 数量（可达数万），
  //    不是物理 GPU 实例数，直接用来推算卡数会导致数值虚高数百倍。
  //    只保留 CVM 类型的物理 GPU 实例用于卡数推算。
  const cvm_only = all.filter((it) => {
    const cat = (it.productCategory || '').toLowerCase();
    if (cat === 'eks') {
      const name = it.name || it.appName || '?';
      console.log(
        `[GPU-Yunxiao] 跳过 EKS 记录: ${name}, count=${it.count}, vmCpu=${it.vmCpu}, family=${it.vmInstanceTypeFamily}`
      );
      return false;
    }
    return true;
  });
  console.log(`[GPU-Yunxiao] 过滤 EKS: ${all.length} 条 → ${cvm_only.length} 条 CVM`);

  const mapped = cvm_only
    .map((it) => {
      const count = Number(it.count) || 0;
      const vmCpu = Number(it.vmCpu) || 0;
      const family = it.vmInstanceTypeFamily || it.instanceFamily || '';
      const avgCpu = count > 0 ? Math.round(vmCpu / count) : 0;
      const gpuPerInstance = estimateGpuCardsPerInstance(family, avgCpu);
      const gpuCards = count * gpuPerInstance;

      const item = mapInsightItem(it, 'count', PRODUCT_ID);
      if (!item) return null;
      item.value = gpuCards;
      item.instance_count = count;
      item.gpu_per_instance = gpuPerInstance;
      item.avg_cpu = avgCpu;
      return item;
    })
    .filter((r) => r && r.value > 0 && isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer, r.app_id))
    .map((r) => {
      const itype = r.instance_type || r.instance_family;
      const cardModel = gpuCardModelOf(itype);
      return cardModel ? { ...r, card_model: cardModel } : r;
    });

  console.log(`[GPU-Yunxiao] ⚠️ 云霄 top-active 数据（活跃量，非存量）: ${mapped.length} 条`);
  return aggregateByCustomer(mapped);
}

module.exports = {
  id: PRODUCT_ID,
  name: 'GPU',
  unit: '卡',
  category: 'compute',
  color: '#8b5cf6',

  async fetchConsumption({ month, env, mock }) {
    // 1. mock 模式
    if (mock || !env.YUNXIAO_TOKEN || !env.YUNXIAO_APPKEY) {
      return generateMockConsumption(PRODUCT_ID, month, { baseTotal: 15000, customerCount: 30 });
    }

    // 2. 优先尝试 CRP（实新值 = 存量数据，最准确）
    const crpData = await fetchFromCRP(month);
    if (crpData && crpData.length > 0) {
      return crpData;
    }

    // 3. CRP 不可用时降级到云霄 OpenAPI（top-active 活跃量）
    return fetchFromYunxiao(month, env);
  }
};
