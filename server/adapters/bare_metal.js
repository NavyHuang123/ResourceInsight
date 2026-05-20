/**
 * 裸金属资源消耗适配器（云霄 top-active BARE_METAL → mock）
 *
 * 数据源：
 *   1. 云霄 OpenAPI top-active（instanceCategory: BARE_METAL）
 *      - 返回客户维度「活跃量」
 *      - 值：vmCpu（CPU 核数）
 *   2. mock（开发/演示模式）
 *
 * 客户过滤（与 GPU/CPU 统一）：
 *   - 白名单过滤：edu-dept2 客户清单
 *   - 黑名单过滤：customer-blacklist.json
 *   - 客户名归一化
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

const PRODUCT_ID = 'bare_metal';
const VALUE_KEY = 'vmCpu'; // 裸金属用 vCPU 核数

/**
 * 通过云霄 OpenAPI 获取裸金属数据
 * @param {string} month
 * @param {object} env
 * @returns {Promise<Array>}
 */
async function fetchFromYunxiao(month, env) {
  console.log(`[BARE_METAL-Yunxiao] 通过 top-active API 获取裸金属数据: ${month}`);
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
      instanceCategory: 'BARE_METAL',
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
      throw new Error(`yunxiao BARE_METAL api failed (HTTP): ${err.response?.status || 'NETWORK'} ${detail}`, {
        cause: err
      });
    }

    const data = resp.data;
    if (!data || data.success === false) {
      const code = data?.code || 'unknown';
      const msg = data?.message || data?.errorDetail || 'no message';
      throw new Error(`yunxiao BARE_METAL api failed (BIZ): ${code} ${msg}`);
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

  console.log(`[BARE_METAL-Yunxiao] ⚠️ 云霄 top-active 数据（活跃量，非存量）: ${mapped.length} 条`);
  return aggregateByCustomer(mapped);
}

module.exports = {
  id: PRODUCT_ID,
  name: '裸金属',
  unit: '核',
  category: 'compute',
  color: '#f97316',

  async fetchConsumption({ month, env, mock }) {
    // 1. mock 模式
    if (mock || !env.YUNXIAO_TOKEN || !env.YUNXIAO_APPKEY) {
      return generateMockConsumption(PRODUCT_ID, month, { baseTotal: 5000, customerCount: 15 });
    }

    // 2. 云霄 OpenAPI（top-active 活跃量）
    return fetchFromYunxiao(month, env);
  }
};
