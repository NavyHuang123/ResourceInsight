/**
 * 运营健康指标服务 — 对接云霄 /compass/operation-metrics/history API
 *
 * 返回平台级运营指标日维度时间序列，每日一条记录，包含：
 *   - healthScore:   运营健康分（0~100）
 *   - sellRate:      售卖率 %（已售 / 可售总量）
 *   - activity:      活跃率 %
 *   - sla:           SLA %（服务可用性）
 *   - cpuTotal:      CPU 总量（核）
 *   - cpuStock:      CPU 库存（核）
 *   - cpuEmpty:      空闲 CPU（核）
 *   - sellThroughRate:  售达率 %
 *   - buyDeliveryDays:  采购交付天数
 *   - moveDeliveryDays: 迁移交付天数
 *   - updateTime:    日期字符串
 *
 * 数据为全平台级别，不按产品/客户维度拆分。
 */
const axios = require('axios');
const { yunxiaoHeaders } = require('../adapters/_common');

/**
 * 拉取运营指标历史数据
 * @param {object} opts
 * @param {object} opts.env       - 环境变量（YUNXIAO_API_BASE_URL/APPKEY/TOKEN）
 * @param {string} [opts.startTime] - 开始时间 'YYYY-MM-DD HH:mm:ss'
 * @param {string} [opts.endTime]   - 结束时间
 * @param {number} [opts.days=90]   - 默认拉取最近 N 天
 * @returns {Promise<{items: Array, source: string}>}
 */
async function fetchOperationMetrics({ env, startTime, endTime, days = 90 } = {}) {
  if (!env.YUNXIAO_TOKEN || !env.YUNXIAO_APPKEY) {
    return { items: [], source: 'unavailable', reason: '云霄凭证未配置' };
  }

  // 默认时间窗：最近 N 天
  if (!startTime || !endTime) {
    const now = new Date();
    const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    startTime = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')} 00:00:00`;
    endTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} 23:59:59`;
  }

  let resp;
  try {
    resp = await axios.post(
      `${env.YUNXIAO_API_BASE_URL}/compass/operation-metrics/history`,
      { startTime, endTime },
      { headers: yunxiaoHeaders(env), timeout: 30000 }
    );
  } catch (err) {
    const detail = err.response?.data
      ? JSON.stringify(err.response.data).slice(0, 500)
      : err.message;
    throw new Error(
      `operation-metrics/history failed (HTTP): ${err.response?.status || 'NETWORK'} ${detail}`,
      { cause: err }
    );
  }

  const data = resp.data;
  if (!data || data.success === false) {
    throw new Error(
      `operation-metrics/history failed (BIZ): ${data?.code || 'unknown'} ${data?.message || 'no message'}`
    );
  }

  // 响应结构：{ data: [...] }，data 直接是数组
  const payload = data.data || data;
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];

  return {
    items: list.map(normalizeMetric).sort((a, b) => a.date.localeCompare(b.date)),
    source: 'yunxiao',
    total: list.length
  };
}

/**
 * 将原始运营指标记录规范化为前端展示格式
 * @param {object} raw - 单条 API 返回记录
 */
function normalizeMetric(raw) {
  // stattime 是毫秒时间戳
  const date = raw.updateTime || (raw.stattime ? new Date(raw.stattime).toISOString().slice(0, 10) : '');

  return {
    date,
    stattime: raw.stattime || 0,

    // 核心指标（百分比/分数）
    healthScore: round2(raw.healthScore),
    sellRate: round2(raw.sellRate),
    activity: round2(raw.activity),
    sla: round2(raw.sla),
    sellTotalRate: round2(raw.sellTotalRate),
    sellThroughRate: round2(raw.sellThroughRate),

    // 交付效率
    buyDeliveryDays: round2(raw.buyDeliveryDays),
    moveDeliveryDays: round2(raw.moveDeliveryDays),

    // CPU 资源指标（核数）
    cpuTotal: raw.cpuTotal || 0,
    cpuStock: raw.cpuStock || 0,
    cpuEmpty: raw.cpuEmpty || 0,
    cpuOnlineAvailable: raw.cpuOnlineAvailable || 0,
    cpuReservedIdle: raw.cpuReservedIdle || 0,
    reserveCpuCount: raw.reserveCpuCount || 0,
    stockPoolLevel: raw.stockPoolLevel || 0,

    // API 成功率
    successfulRate: round2(raw.successfulRate),
    apiSuccessfulRate: round2(raw.apiSuccessfulRate),

    // 采购/退回
    cpuBuy: raw.cpubuy || 0,
    cpuReturn: raw.cpureturn || 0,
    cpuSoldTotal: raw.cpusoldtotal || 0
  };
}

function round2(v) {
  return v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100;
}

module.exports = { fetchOperationMetrics, normalizeMetric };
