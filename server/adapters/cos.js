/**
 * COS 对象存储消耗适配器（云霄 top-active CVM → 估算 → mock）
 *
 * 数据源优先级：
 *   1. 云霄 OpenAPI top-active（instanceCategory: CVM）
 *      - COS 在云霄 top-active 中没有独立类别
 *      - 复用 CVM 客户维度活跃数据，按客户聚合后以 vmCpu（核数）为值
 *      - 单位：核（与 CVM 一致），标签标注为"CVM 关联活跃量"
 *   2. mock（开发/演示模式）
 *
 * 设计说明：
 *   COS 是存储服务，top-active 不直接提供 COS 存储容量数据。
 *   但同一客户的 CVM 使用量可间接反映该客户的整体云资源规模，
 *   因此 COS 适配器复用 CVM 活跃数据作为"关联活跃量"指标。
 *
 * 客户过滤（与 GPU/CPU 统一）：
 *   - 白名单过滤：edu-dept2 客户清单（isEduDept2Customer）
 *   - 黑名单过滤：customer-blacklist.json（isBlacklistedCustomer）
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

const PRODUCT_ID = 'cos';
const VALUE_KEY = 'vmCpu'; // 复用 CVM 核数

/**
 * 通过云霄 OpenAPI 获取 COS 关联数据（CVM 活跃量）
 * @param {string} month
 * @param {object} env
 * @returns {Promise<Array>}
 */
async function fetchFromYunxiao(month, env) {
  console.log(`[COS-Yunxiao] 通过 top-active CVM 获取 COS 关联活跃量: ${month}`);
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
      throw new Error(`yunxiao COS(CVM) api failed (HTTP): ${err.response?.status || 'NETWORK'} ${detail}`, {
        cause: err
      });
    }

    const data = resp.data;
    if (!data || data.success === false) {
      const code = data?.code || 'unknown';
      const msg = data?.message || data?.errorDetail || 'no message';
      throw new Error(`yunxiao COS(CVM) api failed (BIZ): ${code} ${msg}`);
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

  console.log(`[COS-Yunxiao] ⚠️ CVM 关联活跃量（非 COS 存储量）: ${mapped.length} 条`);
  return aggregateByCustomer(mapped);
}

module.exports = {
  id: PRODUCT_ID,
  name: 'COS',
  unit: '核',
  category: 'storage',
  color: '#f59e0b',

  async fetchConsumption({ month, env, mock }) {
    // 1. mock 模式
    if (mock || !env.YUNXIAO_TOKEN || !env.YUNXIAO_APPKEY) {
      return generateMockConsumption(PRODUCT_ID, month, { baseTotal: 120, customerCount: 25 });
    }

    // 2. 云霄 OpenAPI（CVM 活跃量作为关联数据）
    return fetchFromYunxiao(month, env);
  }
};
