/**
 * 数据采集服务：调用适配器 fetchConsumption 并写入数据库
 *
 * T-52: p-limit 并发限流（默认 concurrency=3）
 * T-53: 重试链与 task_logs 关联（最多 3 次重试，指数退避）
 */
const pLimit = require('p-limit');
const db = require('../database');
const { listAdapters, getAdapter } = require('../adapters');
const { normalizeCustomer } = require('../adapters/_common');

/** 并发上限：同时最多 N 个产品在采集（防止打满云霄 API rate limit） */
const CONCURRENCY = Number(process.env.COLLECT_CONCURRENCY) || 3;

/** 重试次数上限 */
const MAX_RETRIES = Number(process.env.COLLECT_MAX_RETRIES) || 3;

/** 重试基础延迟（ms），指数退避 delay = base * 2^attempt */
const RETRY_BASE_DELAY = Number(process.env.COLLECT_RETRY_BASE_DELAY) || 2000;

function currentMonth() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function buildEnv() {
  return {
    // ============ 云霄 OpenAPI（GPU/CPU 共用，P1 真实接入） ============
    YUNXIAO_API_BASE_URL: process.env.YUNXIAO_API_BASE_URL || 'http://api.yunxiao.vstation.woa.com',
    YUNXIAO_APPKEY: process.env.YUNXIAO_APPKEY || '',
    YUNXIAO_TOKEN: process.env.YUNXIAO_TOKEN || '',
    YUNXIAO_INDUSTRY_DEPT: process.env.YUNXIAO_INDUSTRY_DEPT || '',
    YUNXIAO_SALES_CHANNEL_DEPT: process.env.YUNXIAO_SALES_CHANNEL_DEPT || '',

    // ============ 旧版按产品独立配置（保留向后兼容，P2+ 产品仍用） ============
    GPU_API_URL: process.env.GPU_API_URL || '',
    GPU_API_KEY: process.env.GPU_API_KEY || '',
    GPU_API_TOKEN: process.env.GPU_API_TOKEN || '',
    CPU_API_URL: process.env.CPU_API_URL || '',
    CPU_API_KEY: process.env.CPU_API_KEY || '',
    COS_API_URL: process.env.COS_API_URL || '',
    COS_API_KEY: process.env.COS_API_KEY || '',
    CBS_API_URL: process.env.CBS_API_URL || '',
    CBS_API_KEY: process.env.CBS_API_KEY || '',
    TRTC_API_URL: process.env.TRTC_API_URL || '',
    TRTC_API_KEY: process.env.TRTC_API_KEY || '',
    TOKENS_API_URL: process.env.TOKENS_API_URL || '',
    TOKENS_API_KEY: process.env.TOKENS_API_KEY || '',
    BIGDATA_API_URL: process.env.BIGDATA_API_URL || '',
    BIGDATA_API_KEY: process.env.BIGDATA_API_KEY || ''
  };
}

function isMockMode() {
  return String(process.env.USE_MOCK || 'true').toLowerCase() === 'true';
}

/**
 * 产品级互斥锁：同一产品的采集任务并发触发时，第二次直接抛 COLLECT_BUSY
 * 路由层捕获后返回 409。
 */
const inProgress = new Set();

class CollectBusyError extends Error {
  constructor(productId) {
    super(`collect already in progress for product: ${productId}`);
    this.name = 'CollectBusyError';
    this.code = 'COLLECT_BUSY';
    this.status = 409;
  }
}

/**
 * 采集单个产品单个月
 */
async function collectOne(productId, month) {
  const adapter = getAdapter(productId);
  if (!adapter) {
    const err = new Error(`Unknown product: ${productId}`);
    err.status = 404;
    err.code = 'UNKNOWN_PRODUCT';
    throw err;
  }
  if (inProgress.has(productId)) {
    throw new CollectBusyError(productId);
  }
  inProgress.add(productId);
  const targetMonth = month || currentMonth();
  const env = buildEnv();
  const mock = isMockMode();

  const startAt = Date.now();
  let rows;
  try {
    rows = await adapter.fetchConsumption({ month: targetMonth, env, mock });
  } catch (err) {
    db.writeLog({
      task_type: 'collect',
      product: productId,
      level: 'error',
      message: `fetch failed: ${err.message}`,
      detail: err.stack
    });
    inProgress.delete(productId);
    throw err;
  }

  // 写库时附带云霄返回的 6 个新字段；mock 路径无这些字段，全部 null + source=mock
  // raw_payload 仅在 source=yunxiao 时落库一次（首月观察期），后续可改为只写 mismatch
  const normalized = (rows || [])
    .filter((r) => r && r.customer !== undefined && r.customer !== null)
    .map((r) => {
      const source = r.source || (mock ? 'mock' : 'yunxiao');
      const raw = r._raw || r.raw_payload || null;
      return {
        product: productId,
        month: targetMonth,
        customer: normalizeCustomer(r.customer),
        value: Number(r.value) || 0,
        app_id: r.app_id || null,
        uin: r.uin || null,
        instance_family: r.instance_family || null,
        region: r.region || null,
        source,
        raw_payload: raw && source !== 'mock' ? JSON.stringify(raw) : null
      };
    });

  const inserted = db.upsertMonthlyBatch(normalized);
  const costMs = Date.now() - startAt;
  db.writeLog({
    task_type: 'collect',
    product: productId,
    level: 'info',
    message: `month=${targetMonth} rows=${inserted} costMs=${costMs} mock=${mock}`
  });
  inProgress.delete(productId);
  return { product: productId, month: targetMonth, inserted, costMs, mock };
}

/**
 * 带重试的 collectOne 包装（T-53）
 * - 最多重试 MAX_RETRIES 次（默认 3 次），指数退避
 * - 每次重试写 task_logs（level=warn），最终失败写 error
 * - 互斥锁冲突（COLLECT_BUSY）不重试
 * - 参数校验失败（UNKNOWN_PRODUCT）不重试
 *
 * @param {string} productId
 * @param {string} [month]
 * @param {object} [opts] - { maxRetries, baseDelay }
 * @returns {Promise<object>}
 */
async function collectOneWithRetry(productId, month, opts = {}) {
  const maxRetries = opts.maxRetries ?? MAX_RETRIES;
  const baseDelay = opts.baseDelay ?? RETRY_BASE_DELAY;
  let lastErr;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await collectOne(productId, month);
    } catch (err) {
      lastErr = err;
      // 不可重试的错误类型
      if (err.code === 'COLLECT_BUSY' || err.code === 'UNKNOWN_PRODUCT') {
        throw err;
      }
      if (attempt < maxRetries) {
        const delay = baseDelay * Math.pow(2, attempt);
        db.writeLog({
          task_type: 'collect',
          product: productId,
          level: 'warn',
          message: `retry ${attempt + 1}/${maxRetries} after ${delay}ms: ${err.message}`
        });
        await sleep(delay);
      }
    }
  }
  // 所有重试用尽
  db.writeLog({
    task_type: 'collect',
    product: productId,
    level: 'error',
    message: `all ${maxRetries} retries exhausted: ${lastErr.message}`,
    detail: lastErr.stack
  });
  throw lastErr;
}

/** 异步延迟工具 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 采集所有产品当月或指定月（T-52: p-limit 并发受限）
 * - 使用 p-limit 控制并发上限（默认 3）
 * - 每个产品使用 collectOneWithRetry（带重试）
 */
async function collectAll(month, opts = {}) {
  const targetMonth = month || currentMonth();
  const concurrency = opts.concurrency ?? CONCURRENCY;
  const limit = pLimit(concurrency);

  // 先同步产品元数据
  for (const a of listAdapters()) {
    db.upsertProduct({
      id: a.id,
      name: a.name,
      unit: a.unit,
      category: a.category,
      color: a.color
    });
  }

  // 并发受限执行
  const tasks = listAdapters().map((a) =>
    limit(async () => {
      try {
        const r = await collectOneWithRetry(a.id, targetMonth, opts);
        return { ok: true, ...r };
      } catch (err) {
        return { ok: false, product: a.id, month: targetMonth, error: err.message };
      }
    })
  );

  return Promise.all(tasks);
}

/**
 * 初始化：注册产品元数据；可选预热最近 N 月的 mock 数据
 */
async function bootstrap({ prewarmMonths = 0 } = {}) {
  for (const a of listAdapters()) {
    db.upsertProduct({
      id: a.id,
      name: a.name,
      unit: a.unit,
      category: a.category,
      color: a.color
    });
  }
  if (prewarmMonths > 0) {
    const now = new Date();
    for (let i = prewarmMonths - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      for (const a of listAdapters()) {
        const existing = db.getMonthly(a.id, mm);
        if (existing && existing.length > 0) continue;
        try {
          await collectOne(a.id, mm);
        } catch {
          // 忽略单个失败，继续
        }
      }
    }
  }
}

module.exports = {
  collectOne,
  collectOneWithRetry,
  collectAll,
  bootstrap,
  currentMonth,
  inProgress,
  CollectBusyError,
  // 暴露配置供测试验证
  CONCURRENCY,
  MAX_RETRIES,
  RETRY_BASE_DELAY
};
