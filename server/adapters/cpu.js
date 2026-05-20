/**
 * CPU 核数消耗适配器（CRP 优先 → 云霄 OpenAPI 兜底 → mock）
 *
 * 数据源优先级：
 *   1. CRP crp.woa.com（计费用量/实新值，最准确的存量数据）
 *      - API: getHistoricalScaleMonthlySliceTable
 *      - 直接返回 CPU 核数（vCPU 计费用量）
 *      - 通过 Puppeteer 浏览器 fetch，SmartGate/IOA 自动 mTLS 认证
 *   2. 云霄 OpenAPI（top-active 活跃量，作为降级兜底）
 *      - 注意：top-active 返回"活跃使用量"，仅为 CRP 存量的 ~25%
 *   3. mock（开发/演示模式）
 *
 * 客户过滤（与 yunxiao-agent 统一）：
 *   - 白名单过滤：edu-dept2 客户清单（isEduDept2Customer）
 *   - 黑名单过滤：customer-blacklist.json（isBlacklistedCustomer）
 *   - 客户名归一化：CUSTOMER_MERGE_MAP（作业帮系、好未来系）
 *
 * 关联：yunxiao-agent/server/crpClient.js#queryCpuByCustomer
 */
const axios = require('axios');
const {
  generateMockConsumption,
  yunxiaoHeaders,
  yunxiaoTimeFmt,
  yunxiaoIndustryFilter,
  mapInsightItem,
  aggregateByCustomer,
  isEduDept2Customer,
  isBlacklistedCustomer
} = require('./_common');

const PRODUCT_ID = 'cpu';
const VALUE_KEY = 'vmCpu'; // CPU 用 vmCpu（vCPU 核心数），云霄真实响应字段

/**
 * 尝试通过 CRP 获取 CPU 数据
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
      console.log(`[CPU-CRP] 浏览器不可用: ${browserStatus.reason}，跳过 CRP`);
      return null;
    }

    console.log(`[CPU-CRP] 通过 CRP 获取 CPU 数据: ${month}`);
    const result = await crpClient.queryCpuByCustomer({
      startYearMonth: month,
      endYearMonth: month
    });

    if (!result || !result.data || !Array.isArray(result.data)) {
      console.log('[CPU-CRP] CRP 返回数据为空');
      return null;
    }

    // 提取指定月份的客户数据
    const customerList = crpClient.extractMonthData(result.data, month);
    if (customerList.length === 0) {
      console.log(`[CPU-CRP] ${month} 无客户数据`);
      return null;
    }

    // 应用白名单 + 黑名单过滤
    const filtered = customerList.filter((r) => isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer));

    console.log(`[CPU-CRP] ✅ CRP 数据获取成功: ${customerList.length} 客户 → 过滤后 ${filtered.length} 客户`);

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
    console.error(`[CPU-CRP] CRP 获取失败: ${err.message}`);
    return null;
  }
}

/**
 * 通过云霄 OpenAPI 获取 CPU 数据（降级路径）
 * @param {string} month
 * @param {object} env
 * @returns {Promise<Array>}
 */
async function fetchFromYunxiao(month, env) {
  console.log(`[CPU-Yunxiao] 降级到云霄 top-active API: ${month}`);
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
      appId: [], // 不做服务端 AppID 过滤：映射不完整会遗漏客户，改为客户端过滤
      uin: [],
      cvmPayMode: [],
      instanceCategory: 'CVM',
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
      throw new Error(`yunxiao CPU api failed (HTTP): ${err.response?.status || 'NETWORK'} ${detail}`, {
        cause: err
      });
    }

    const data = resp.data;
    if (!data || data.success === false) {
      const code = data?.code || 'unknown';
      const msg = data?.message || data?.errorDetail || 'no message';
      throw new Error(`yunxiao CPU api failed (BIZ): ${code} ${msg}`);
    }

    const payload = data.data || data;
    const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.list) ? payload.list : [];
    all.push(...list);
    nextToken = payload?.nextToken || '';
    pageCount++;
  } while (nextToken && pageCount < MAX_PAGES);

  // 字段映射 + 白名单 + 黑名单过滤 + 按客户聚合
  const mapped = all
    .map((it) => mapInsightItem(it, VALUE_KEY, PRODUCT_ID))
    .filter((r) => r && r.value > 0 && isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer, r.app_id));

  console.log(`[CPU-Yunxiao] ⚠️ 云霄 top-active 数据（活跃量，非存量）: ${mapped.length} 条`);
  return aggregateByCustomer(mapped);
}

module.exports = {
  id: PRODUCT_ID,
  name: 'CPU',
  unit: '核',
  category: 'compute',
  color: '#3b82f6',

  async fetchConsumption({ month, env, mock }) {
    // 1. mock 模式
    if (mock || !env.YUNXIAO_TOKEN || !env.YUNXIAO_APPKEY) {
      return generateMockConsumption(PRODUCT_ID, month, { baseTotal: 80000, customerCount: 35 });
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
