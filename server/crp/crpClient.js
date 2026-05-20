/**
 * CRP 数据客户端
 * 从 crp.woa.com 获取 GPU 卡数和 CPU 核数（按客户维度、按月份）
 *
 * 数据源：CRP 报表 API getHistoricalScaleMonthlySliceTable
 *   - 返回"计费用量"（实新值），是存量概念，远比云霄 top-active "活跃量"准确
 *   - GPU 单位：卡数，CPU 单位：核数
 *   - 维度：按客户简称、行业部门、机型、可用区
 *
 * 架构：通过 crpBrowser.js 在 Puppeteer 浏览器上下文中执行 fetch()，
 *       SmartGate/IOA mTLS 自动认证，无需手动管理 Cookie。
 *
 * 参考来源：yunxiao-agent/server/crpClient.js
 */
const crpBrowser = require('./crpBrowser');

// CRP API 路径前缀
const CRP_REPORT_PATH = '/cloud-demand-app/industry-cockpit-v3/report';

console.log('[CRP-Client] 🚀 使用浏览器 fetch 模式 — SmartGate/IOA 自动认证');

/**
 * 判断错误是否是 CRP 认证过期导致的
 */
function isCRPCookieExpiredError(err) {
  if (!err || !err.message) return false;
  const msg = err.message;
  return msg.includes('Cookie 过期') || msg.includes('重定向') || msg.includes('登录页') || msg.includes('认证失败');
}

/**
 * 通用 CRP API 请求函数
 */
async function crpRequest(method, params) {
  const apiPath = `${CRP_REPORT_PATH}/${method}`;
  const body = {
    jsonrpc: '2.0',
    id: `ri-${Date.now()}.${Math.random().toString().slice(2, 18)}`,
    method,
    params
  };

  try {
    return await crpBrowser.crpFetch(apiPath, body, {
      referer: 'https://crp.woa.com/report/history-scale-feature'
    });
  } catch (firstErr) {
    if (!firstErr._cookieExpired && !isCRPCookieExpiredError(firstErr)) {
      throw firstErr;
    }

    console.log(`[CRP-Client] ⚠️ 认证过期 (method: ${method})，尝试刷新浏览器页面后重试…`);

    try {
      const { page } = await crpBrowser.getOrCreateBrowser();
      await page.goto('https://crp.woa.com/report/history-scale-feature', {
        waitUntil: 'networkidle2',
        timeout: 60000
      });
      await new Promise((r) => setTimeout(r, 3000));
      console.log(`[CRP-Client] 浏览器页面已刷新，重试请求: ${method}`);
      return await crpBrowser.crpFetch(apiPath, body, {
        referer: 'https://crp.woa.com/report/history-scale-feature'
      });
    } catch (retryErr) {
      console.log(`[CRP-Client] ❌ 刷新后重试仍失败: ${retryErr.message}`);
      throw retryErr;
    }
  }
}

/**
 * 查询 GPU 卡数（按客户维度）
 *
 * CRP 参数完全对齐官方页面真实请求（crp.woa.com/report/history-scale-feature）
 *
 * @param {Object} options
 * @param {string} options.startYearMonth - 起始月份 "YYYY-MM"
 * @param {string} options.endYearMonth - 结束月份 "YYYY-MM"
 * @param {string[]} [options.industryDept] - 行业部门
 * @returns {Promise<{data: Array, count: number}>}
 */
async function queryGpuByCustomer(options = {}) {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const params = {
    product: 'GPU',
    queryRange: '计费用量',
    appRole: ['正常售卖', 'EKS', 'EMR', '其他'],
    customerType: [0, 1, 2, 3, 99, -1],
    industryDept: options.industryDept || ['智慧行业二部'],
    warZone: [],
    unit: '卡数',
    disDims: ['industryDept', 'customerShortName', 'instanceType', 'zoneName'],
    isPayModeFive: false,
    startYearMonth: options.startYearMonth || currentMonth,
    endYearMonth: options.endYearMonth || currentMonth,
    dims: ['industryDept', 'customerShortName'],
    topN: 0
  };

  return crpRequest('getHistoricalScaleMonthlySliceTable', params);
}

/**
 * 查询 CPU 核数（按客户维度）
 *
 * @param {Object} options
 * @param {string} options.startYearMonth - 起始月份 "YYYY-MM"
 * @param {string} options.endYearMonth - 结束月份 "YYYY-MM"
 * @param {string[]} [options.industryDept] - 行业部门
 * @returns {Promise<{data: Array, count: number}>}
 */
async function queryCpuByCustomer(options = {}) {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const params = {
    product: 'CVM CPU',
    queryRange: '计费用量',
    appRole: ['正常售卖', 'EKS', 'EMR', '其他'],
    customerType: [0, 1, 2, 3, 99, -1],
    industryDept: options.industryDept || ['智慧行业二部'],
    warZone: [],
    unit: '核数',
    disDims: ['industryDept', 'customerShortName', 'instanceType', 'zoneName'],
    isPayModeFive: false,
    startYearMonth: options.startYearMonth || currentMonth,
    endYearMonth: options.endYearMonth || currentMonth,
    dims: ['industryDept', 'customerShortName'],
    topN: 0
  };

  return crpRequest('getHistoricalScaleMonthlySliceTable', params);
}

/**
 * 查询月度变化（净增/新增/退回）
 *
 * @param {Object} options
 * @param {string} options.category - 'GPU' 或 'CPU'
 * @param {string} options.demandType - '净增' | '新增' | '退回'
 * @param {string} options.startYearMonth
 * @param {string} options.endYearMonth
 * @param {string[]} [options.industryDept]
 * @returns {Promise<{data: Array, count: number}>}
 */
async function queryMonthlyChange(options = {}) {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const category = options.category || 'GPU';

  const params = {
    product: category === 'GPU' ? 'GPU' : 'CVM CPU',
    queryRange: '计费用量',
    demandType: options.demandType || '净增',
    appRole: ['正常售卖', 'EKS', 'EMR', '其他', 'CDH', 'GOCP', '预扣包'],
    customerType: [0, 1, 2, 3, 99, -1],
    industryDept: options.industryDept || ['智慧行业二部'],
    warZone: [],
    unit: category === 'GPU' ? '卡数' : '核数',
    disDims: ['industryDept', 'customerShortName', 'instanceType', 'zoneName'],
    isPayModeFive: false,
    startYearMonth: options.startYearMonth || currentMonth,
    endYearMonth: options.endYearMonth || currentMonth,
    dims: ['industryDept'],
    topN: 0
  };

  return crpRequest('getHistoricalScaleMonthlySliceChangeTable', params);
}

/**
 * 客户名称聚合映射：将同一家公司的多个账号合并
 * 与 yunxiao-agent 的 CUSTOMER_MERGE_MAP 保持一致
 */
const CUSTOMER_MERGE_MAP = {
  'cloud whale': '作业帮',
  polyspark: '作业帮',
  polybuzz: '作业帮',
  好未来: '好未来',
  世纪好未来: '好未来',
  新唐思创: '好未来'
};

/**
 * 标准化客户名称：将子品牌/子账号名映射为母公司名称
 * @param {string} name - 原始客户名
 * @returns {string} 标准化后的名称
 */
function normalizeCustomerName(name) {
  if (!name) return '未知客户';
  const lower = name.toLowerCase().trim();
  if (CUSTOMER_MERGE_MAP[lower]) return CUSTOMER_MERGE_MAP[lower];
  for (const [key, target] of Object.entries(CUSTOMER_MERGE_MAP)) {
    if (lower.includes(key)) return target;
  }
  return name;
}

/**
 * 从 CRP 返回数据中提取指定月份的客户→用量映射
 *
 * @param {Array} data - CRP 返回的 data 数组
 * @param {string} targetMonth - 目标月份 "YYYY-MM"
 * @returns {Array<{customer: string, value: number}>} 客户消耗列表
 */
function extractMonthData(data, targetMonth) {
  const customerMap = {};
  if (!Array.isArray(data)) return [];

  data.forEach((item) => {
    let customer = item.customerShortName || '未知客户';
    if (customer === 'uin:0' || !customer) return;

    // 聚合同公司多账号
    customer = normalizeCustomerName(customer);

    const monthEntry = (item.monthData || []).find((m) => m.key === targetMonth);
    if (monthEntry && monthEntry.value > 0) {
      customerMap[customer] = (customerMap[customer] || 0) + monthEntry.value;
    }
  });

  return Object.entries(customerMap).map(([customer, value]) => ({
    customer,
    value: Math.round(value * 100) / 100
  }));
}

/**
 * 检查 CRP 浏览器模式是否可用（发送测试请求）
 * @returns {Promise<{available: boolean, reason?: string}>}
 */
async function checkAvailability() {
  const browserStatus = crpBrowser.checkBrowserAvailable();
  if (!browserStatus.available) {
    return { available: false, reason: `浏览器不可用: ${browserStatus.reason}` };
  }

  try {
    const result = await crpRequest('getHistoricalScaleMonthlySliceTable', {
      product: 'CVM CPU',
      queryRange: '计费用量',
      appRole: ['正常售卖'],
      customerType: [0],
      industryDept: ['智慧行业二部'],
      warZone: [],
      unit: '核数',
      disDims: ['industryDept'],
      isPayModeFive: false,
      startYearMonth: '2026-01',
      endYearMonth: '2026-01',
      dims: ['industryDept'],
      topN: 0
    });
    return { available: true, data: result };
  } catch (err) {
    if (err._cookieExpired) {
      return { available: false, reason: '认证已过期' };
    }
    return { available: false, reason: err.message };
  }
}

module.exports = {
  queryGpuByCustomer,
  queryCpuByCustomer,
  queryMonthlyChange,
  normalizeCustomerName,
  extractMonthData,
  checkAvailability,
  CUSTOMER_MERGE_MAP,
  // 暴露底层工具供调试
  crpRequest,
  getBrowserStatus: crpBrowser.getStatus,
  closeBrowser: crpBrowser.closeBrowser,
  checkBrowserAvailable: crpBrowser.checkBrowserAvailable
};
