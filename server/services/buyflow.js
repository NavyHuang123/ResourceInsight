/**
 * 资源异动数据服务 — 对接云霄 buy-flow/list API
 *
 * buy-flow/list 返回的是平台级采购流（水位补充单），而非客户级交付单。
 * 字段说明：
 *   - reservedForAppId: 客户名/项目名数组（不是真实 AppID）
 *   - reason: 采购原因（含客户/行业信息的自然语言描述）
 *   - instanceFamily: 机型族（逗号分隔多值）
 *   - hostType: 母机型号
 *   - count / completedCount: 采购台数 / 已完成
 *   - totalCpuCount: 总 CPU 核数
 *   - destinationZone / destinationRegion: 目标可用区/地域
 *   - status: PENDING / IN_PROGRESS / DONE / CANCELLED
 *   - createDate / expectedFinishTime: 创建/预期完成时间
 *
 * 分页：支持 pageIndex + pageSize，totalCount 返回全量条数
 */
const axios = require('axios');
const { yunxiaoHeaders } = require('../adapters/_common');

/**
 * 拉取 buy-flow/list 数据
 * @param {object} opts
 * @param {object} opts.env  - 环境变量（YUNXIAO_API_BASE_URL/APPKEY/TOKEN）
 * @param {number} [opts.pageSize=50]
 * @param {number} [opts.maxRecords=200] - 最大获取条数
 * @returns {Promise<{items: Array, totalCount: number}>}
 */
async function fetchBuyFlows({ env, pageSize = 50, maxRecords = 200 } = {}) {
  if (!env.YUNXIAO_TOKEN || !env.YUNXIAO_APPKEY) {
    return { items: [], totalCount: 0, source: 'mock' };
  }

  const all = [];
  let totalCount;
  let page = 0;
  const maxPages = Math.ceil(maxRecords / pageSize);

  do {
    let resp;
    try {
      resp = await axios.post(
        `${env.YUNXIAO_API_BASE_URL}/beacon/flow/buy-flow/list`,
        { pageIndex: page, pageSize },
        { headers: yunxiaoHeaders(env), timeout: 30000 }
      );
    } catch (err) {
      const detail = err.response?.data ? JSON.stringify(err.response.data).slice(0, 500) : err.message;
      throw new Error(`buy-flow/list failed (HTTP): ${err.response?.status || 'NETWORK'} ${detail}`, { cause: err });
    }

    const data = resp.data;
    if (!data || data.success === false) {
      throw new Error(`buy-flow/list failed (BIZ): ${data?.code || 'unknown'} ${data?.message || 'no message'}`);
    }

    const payload = data.data || {};
    const list = Array.isArray(payload.data) ? payload.data : [];
    totalCount = payload.totalCount || 0;
    all.push(...list);
    page++;
  } while (all.length < Math.min(maxRecords, totalCount) && page < maxPages);

  return {
    items: all.slice(0, maxRecords).map(normalizeBuyFlow),
    totalCount,
    source: 'yunxiao'
  };
}

/**
 * 将 buy-flow 原始数据规范化为前端展示格式
 */
function normalizeBuyFlow(raw) {
  const appIds = raw.reservedForAppId || [];
  // reservedForAppId 是客户名/项目名数组（"沃尔玛"、"安全库存"）
  const isCustomerOrder = appIds.length > 0 && !appIds.every((id) => id === '安全库存' || id === '');
  const customerName = isCustomerOrder ? appIds.filter((id) => id !== '安全库存' && id !== '').join(', ') : '安全库存';

  // 从 reason 中提取行业线索
  const reason = raw.reason || '';

  // 从 instanceFamily（逗号分隔）中取首项作为主机型族
  const families = (raw.instanceFamily || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const primaryFamily = families[0] || '';

  // 判断是 GPU 还是 CPU 类型
  const gpuFamilyPrefixes = ['GN', 'GC', 'PNV', 'HCCPNV', 'HCCPD', 'HCCPH', 'HCCPK', 'GT', 'GI', 'BMG', 'PTX'];
  const isGpu = families.some((f) => gpuFamilyPrefixes.some((p) => f.startsWith(p)));
  const productKind = isGpu ? 'gpu' : 'cpu';

  return {
    id: raw.flowId || raw.erpOrderId || `bf-${Date.now()}`,
    event: 'open', // buy-flow 都是采购（新开）
    customerName,
    isCustomerOrder,
    region: raw.destinationZone || raw.destinationRegion || '',
    campus: raw.destinationCampus || '',
    productKind,
    instanceFamily: primaryFamily,
    instanceFamilies: families,
    hostType: raw.hostType || '',
    count: raw.count || 0,
    completedCount: raw.completedCount || 0,
    primaryQty: raw.totalCpuCount || 0,
    hostCpuCount: raw.hostCpuCount || 0,
    status: raw.status || 'PENDING',
    reason: reason.slice(0, 200),
    creator: raw.creator || '',
    createDate: raw.createDate || '',
    expectedFinishTime: raw.expectedFinishTime || '',
    source: 'yunxiao'
  };
}

module.exports = { fetchBuyFlows, normalizeBuyFlow };
