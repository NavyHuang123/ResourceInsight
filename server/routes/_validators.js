/**
 * 路由层入参校验中间件
 * 关联 tasks.md 任务 1.1.1 / 1.1.2
 *
 * 设计原则：
 *   1) 所有校验函数失败时抛出 ValidationError（status=400）
 *   2) 错误对象包含稳定的 code，便于前端区分场景
 *   3) 不在此处做存在性查询（DB），仅做格式 / 范围 / 白名单校验
 */
const { getAdapter } = require('../adapters');

const ERROR_CODES = {
  UNKNOWN_PRODUCT: 'UNKNOWN_PRODUCT',
  INVALID_MONTH: 'INVALID_MONTH',
  INVALID_LIMIT: 'INVALID_LIMIT',
  INVALID_CUSTOMER: 'INVALID_CUSTOMER',
  INVALID_MONTHS: 'INVALID_MONTHS',
  INVALID_MODE: 'INVALID_MODE'
};

class ValidationError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
    this.code = code || 'INVALID_PARAM';
  }
}

/** YYYY-MM 格式正则；月份范围 01-12 */
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** 校验 product 是否在已注册适配器白名单内 */
function validateProduct(product) {
  if (!product || typeof product !== 'string') {
    throw new ValidationError('product is required', ERROR_CODES.UNKNOWN_PRODUCT);
  }
  if (!getAdapter(product)) {
    throw new ValidationError(`unknown product: ${product}`, ERROR_CODES.UNKNOWN_PRODUCT);
  }
  return product;
}

/** 校验单个月份字符串 */
function validateMonth(month, { required = false } = {}) {
  if (month === undefined || month === null || month === '') {
    if (required) throw new ValidationError('month is required', ERROR_CODES.INVALID_MONTH);
    return null;
  }
  if (typeof month !== 'string' || !MONTH_RE.test(month)) {
    throw new ValidationError(`invalid month format: ${month} (expect YYYY-MM)`, ERROR_CODES.INVALID_MONTH);
  }
  return month;
}

/** 校验 limit/topN 范围 [min, max] */
function validateLimit(limit, { min = 1, max = 50, fallback = 10 } = {}) {
  if (limit === undefined || limit === null || limit === '') return fallback;
  const n = Number(limit);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new ValidationError(`invalid limit: ${limit}`, ERROR_CODES.INVALID_LIMIT);
  }
  if (n < min || n > max) {
    throw new ValidationError(`limit out of range [${min}, ${max}]: ${n}`, ERROR_CODES.INVALID_LIMIT);
  }
  return n;
}

/** 校验客户名长度 1~64，去前后空格 */
function validateCustomer(customer, { required = true } = {}) {
  if (customer === undefined || customer === null || customer === '') {
    if (required) throw new ValidationError('customer is required', ERROR_CODES.INVALID_CUSTOMER);
    return null;
  }
  if (typeof customer !== 'string') {
    throw new ValidationError('customer must be string', ERROR_CODES.INVALID_CUSTOMER);
  }
  const trimmed = customer.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    throw new ValidationError(`customer length must be 1-64`, ERROR_CODES.INVALID_CUSTOMER);
  }
  return trimmed;
}

/** 校验逗号分隔的月份列表（compare 接口用），最多 12 个 */
function validateMonths(monthsParam, { max = 12 } = {}) {
  if (!monthsParam) return [];
  const list = String(monthsParam)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length > max) {
    throw new ValidationError(`too many months (max ${max})`, ERROR_CODES.INVALID_MONTHS);
  }
  for (const m of list) {
    if (!MONTH_RE.test(m)) {
      throw new ValidationError(`invalid month in list: ${m}`, ERROR_CODES.INVALID_MONTHS);
    }
  }
  return list;
}

/** 校验枚举值 mode（保留：未来 anomaly mode 等） */
function validateMode(mode, allowed, { required = false, fallback = null } = {}) {
  if (!mode) {
    if (required) throw new ValidationError('mode is required', ERROR_CODES.INVALID_MODE);
    return fallback;
  }
  if (!Array.isArray(allowed) || !allowed.includes(mode)) {
    throw new ValidationError(
      `invalid mode: ${mode} (allowed: ${(allowed || []).join('|')})`,
      ERROR_CODES.INVALID_MODE
    );
  }
  return mode;
}

/**
 * Express middleware：把 :product 路由参数前置校验
 * 用法：router.get('/overview/:product', requireProduct, handler)
 */
function requireProduct(req, _res, next) {
  try {
    validateProduct(req.params.product);
    next();
  } catch (e) {
    next(e);
  }
}

module.exports = {
  ERROR_CODES,
  ValidationError,
  validateProduct,
  validateMonth,
  validateLimit,
  validateCustomer,
  validateMonths,
  validateMode,
  requireProduct
};
