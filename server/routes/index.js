/**
 * 路由汇总
 *  - 所有 :product 端点前置 requireProduct 中间件做白名单校验
 *  - month/customer/limit 等参数在 handler 内 try { validateXxx } catch(e) { return next(e) }
 *  - 不再裸用 res.status(400).json，统一交给 server/index.js 错误中间件按
 *    `{ ok:false, error, code }` 壳输出
 */
const express = require('express');
const db = require('../database');
const { listAdapters, getAdapter } = require('../adapters');
const aggregator = require('../services/aggregator');
const anomalySvc = require('../services/anomaly');
const collector = require('../services/collector');
const cache = require('../services/cache');
const buyflowSvc = require('../services/buyflow');
const opMetricsSvc = require('../services/operationMetrics');
const { isSchedulerRunning } = require('../scheduler');
const {
  requireProduct,
  validateMonth,
  validateLimit,
  validateCustomer,
  validateMonths,
  ERROR_CODES,
  ValidationError
} = require('./_validators');

const router = express.Router();

function prevMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function sameMonthLastYear(month) {
  const [y, m] = month.split('-').map(Number);
  return `${y - 1}-${String(m).padStart(2, '0')}`;
}

// -------- 健康检查 --------
router.get('/health', (req, res) => {
  res.json({
    ok: true,
    ts: new Date().toISOString(),
    productsCount: listAdapters().length,
    rows: db.countAllRows(),
    mock: String(process.env.USE_MOCK || 'true').toLowerCase() === 'true'
  });
});

// -------- 产品列表 --------
router.get('/products', (req, res) => {
  const adapters = listAdapters().map((a) => ({
    id: a.id,
    name: a.name,
    unit: a.unit,
    category: a.category,
    color: a.color
  }));
  res.json({ ok: true, data: adapters });
});

// -------- 月份列表 --------
router.get('/months/:product', requireProduct, (req, res) => {
  const months = db.getMonths(req.params.product);
  res.json({ ok: true, data: months });
});

// -------- 概览卡片（某产品某月） --------
router.get('/overview/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const adapter = getAdapter(productId);
    const monthArg = validateMonth(req.query.month);

    const months = db.getMonths(productId);
    if (months.length === 0) {
      return res.json({
        ok: true,
        data: {
          product: productId,
          name: adapter.name,
          unit: adapter.unit,
          month: null,
          total: 0,
          customers: 0,
          mom: null,
          yoy: null,
          topShare: 0
        }
      });
    }
    const month = monthArg || months[months.length - 1];
    const rows = db.getMonthly(productId, month);
    const agg = aggregator.aggregateTopN(rows, 10);

    const pm = prevMonth(month);
    const ly = sameMonthLastYear(month);
    const prevRows = db.getMonthly(productId, pm);
    const lyRows = db.getMonthly(productId, ly);
    const prevTotal = prevRows.reduce((s, r) => s + (Number(r.value) || 0), 0);
    const lyTotal = lyRows.reduce((s, r) => s + (Number(r.value) || 0), 0);

    const topShare = agg.total > 0 ? agg.top.reduce((s, r) => s + r.value, 0) / agg.total : 0;

    res.json({
      ok: true,
      data: {
        product: productId,
        name: adapter.name,
        unit: adapter.unit,
        color: adapter.color,
        month,
        total: Math.round(agg.total * 100) / 100,
        customers: agg.customersCount,
        mom: anomalySvc.computeMoM(prevTotal, agg.total),
        yoy: anomalySvc.computeYoY(lyTotal, agg.total),
        topShare: Math.round(topShare * 10000) / 100, // %
        topN: agg.top,
        otherValue: Math.round(agg.otherValue * 100) / 100
      }
    });
  } catch (e) {
    return next(e);
  }
});

// -------- TOP-N （单月） --------
router.get('/top/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const adapter = getAdapter(productId);
    const topN = validateLimit(req.query.n, { min: 1, max: 50, fallback: 10 });
    const monthArg = validateMonth(req.query.month);

    const months = db.getMonths(productId);
    const month = monthArg || months[months.length - 1];
    if (!month) {
      return res.json({ ok: true, data: { month: null, top: [], otherValue: 0, total: 0, customersCount: 0 } });
    }
    const rows = db.getMonthly(productId, month);
    const agg = aggregator.aggregateTopN(rows, topN);
    res.json({
      ok: true,
      data: {
        product: productId,
        month,
        unit: adapter.unit,
        color: adapter.color,
        total: Math.round(agg.total * 100) / 100,
        customersCount: agg.customersCount,
        otherValue: Math.round(agg.otherValue * 100) / 100,
        top: agg.top.map((r) => ({
          rank: r.rank,
          customer: r.customer,
          value: Math.round(r.value * 100) / 100,
          ratio: Math.round(r.ratio * 10000) / 100
        }))
      }
    });
  } catch (e) {
    return next(e);
  }
});

// -------- 趋势（所有月的 TOP-N 客户 + 其他 + 总量） --------
router.get('/trend/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const adapter = getAdapter(productId);
    const topN = validateLimit(req.query.n, { min: 1, max: 20, fallback: 10 });

    const months = db.getMonths(productId);
    if (months.length === 0) return res.json({ ok: true, data: { months: [], totals: [], series: [] } });

    const lastMonth = months[months.length - 1];
    const lastRows = db.getMonthly(productId, lastMonth);
    const baseTop = [...lastRows]
      .sort((a, b) => b.value - a.value)
      .slice(0, topN)
      .map((r) => r.customer);

    const totals = [];
    const seriesMap = new Map(baseTop.map((c) => [c, []]));
    const otherSeries = [];
    for (const m of months) {
      const rows = db.getMonthly(productId, m);
      const total = rows.reduce((s, r) => s + (Number(r.value) || 0), 0);
      totals.push(Math.round(total * 100) / 100);
      let topSum = 0;
      for (const c of baseTop) {
        const hit = rows.find((r) => r.customer === c);
        const v = hit ? Number(hit.value) || 0 : 0;
        seriesMap.get(c).push(Math.round(v * 100) / 100);
        topSum += v;
      }
      otherSeries.push(Math.round((total - topSum) * 100) / 100);
    }

    const series = baseTop.map((c) => ({ customer: c, values: seriesMap.get(c) }));
    series.push({ customer: '其他', values: otherSeries });

    res.json({
      ok: true,
      data: {
        product: productId,
        unit: adapter.unit,
        color: adapter.color,
        months,
        totals,
        series
      }
    });
  } catch (e) {
    return next(e);
  }
});

// -------- 月度变化（环比/同比） --------
router.get('/monthly-change/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const months = db.getMonths(productId);
    const totals = db.getTotalsByMonth(productId);
    const map = new Map(totals.map((r) => [r.month, Number(r.total) || 0]));
    const list = months.map((m) => {
      const cur = map.get(m) || 0;
      const prev = map.get(prevMonth(m)) || 0;
      const ly = map.get(sameMonthLastYear(m)) || 0;
      return {
        month: m,
        total: Math.round(cur * 100) / 100,
        mom: anomalySvc.computeMoM(prev, cur),
        yoy: anomalySvc.computeYoY(ly, cur)
      };
    });
    res.json({ ok: true, data: list });
  } catch (e) {
    return next(e);
  }
});

// -------- 对比矩阵（多月 TOP-N 客户对比） --------
router.get('/compare/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const adapter = getAdapter(productId);
    const topN = validateLimit(req.query.n, { min: 1, max: 20, fallback: 10 });
    const monthsParam = validateMonths(req.query.months);

    let targetMonths = monthsParam;
    if (targetMonths.length === 0) {
      const all = db.getMonths(productId);
      targetMonths = all.slice(-3);
    }
    const monthsData = targetMonths.map((m) => ({ month: m, rows: db.getMonthly(productId, m) }));
    const matrix = aggregator.buildCompareMatrix(monthsData, topN);
    res.json({
      ok: true,
      data: {
        product: productId,
        unit: adapter.unit,
        ...matrix,
        matrix: matrix.matrix.map((r) => ({
          customer: r.customer,
          values: r.values.map((v) => Math.round(v * 100) / 100)
        }))
      }
    });
  } catch (e) {
    return next(e);
  }
});

// -------- 异常检测（最近一月） --------
router.get('/anomaly/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const adapter = getAdapter(productId);
    const monthArg = validateMonth(req.query.month);
    const topN = validateLimit(req.query.n, { min: 5, max: 50, fallback: 20 });

    const months = db.getMonths(productId);
    if (months.length === 0) return res.json({ ok: true, data: [] });
    const month = monthArg || months[months.length - 1];
    const rows = db.getMonthly(productId, month);
    const top = [...rows].sort((a, b) => b.value - a.value).slice(0, topN);

    const result = top.map((r) => {
      const hist = db.getCustomerHistory(productId, r.customer, prevMonth(month), 6);
      const values = hist.map((h) => Number(h.value) || 0);
      const d = anomalySvc.detectBy3Sigma(values, Number(r.value) || 0);
      return {
        customer: r.customer,
        value: Math.round((Number(r.value) || 0) * 100) / 100,
        mean: Math.round(d.mean * 100) / 100,
        std: Math.round(d.std * 100) / 100,
        z: d.z,
        level: d.level,
        anomaly: d.anomaly
      };
    });
    // 按 |z| 降序，异常优先
    result.sort((a, b) => {
      if (a.anomaly !== b.anomaly) return a.anomaly ? -1 : 1;
      return Math.abs(b.z) - Math.abs(a.z);
    });
    res.json({ ok: true, data: { product: productId, month, unit: adapter.unit, items: result } });
  } catch (e) {
    return next(e);
  }
});

// -------- 客户历史（用于下钻图） --------
router.get('/customer/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const adapter = getAdapter(productId);
    const customer = validateCustomer(req.query.customer, { required: true });

    const months = db.getMonths(productId);
    const values = months.map((m) => {
      const rows = db.getMonthly(productId, m);
      const hit = rows.find((r) => r.customer === customer);
      return hit ? Number(hit.value) || 0 : 0;
    });
    res.json({
      ok: true,
      data: { product: productId, unit: adapter.unit, customer, months, values }
    });
  } catch (e) {
    return next(e);
  }
});

// -------- CSV 导出 --------
router.get('/export/:product', requireProduct, (req, res, next) => {
  try {
    const productId = req.params.product;
    const adapter = getAdapter(productId);
    const rows = db.getAllMonthly(productId);
    const lines = ['month,customer,value,unit'];
    for (const r of rows) {
      const safeCustomer = String(r.customer).replace(/"/g, '""');
      lines.push(`${r.month},"${safeCustomer}",${r.value},${adapter.unit}`);
    }
    const csv = lines.join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${productId}-consumption.csv"`);
    res.send('\ufeff' + csv);
  } catch (e) {
    return next(e);
  }
});

// -------- 触发采集 --------
// T-62: 调度器互斥 —— 定时采集进行中时，手动触发返回 409
router.post('/collect/:product', requireProduct, async (req, res, next) => {
  try {
    if (isSchedulerRunning()) {
      return res.status(409).json({
        ok: false,
        error: '定时采集任务正在执行，请稍候重试',
        code: 'SCHEDULER_BUSY'
      });
    }
    const monthArg = validateMonth(req.query.month || req.body?.month);
    const r = await collector.collectOne(req.params.product, monthArg || undefined);
    cache.clear();
    res.json({ ok: true, data: r });
  } catch (e) {
    // 产品级互斥锁冲突走 409
    if (e && e.code === 'COLLECT_BUSY') {
      return res.status(409).json({ ok: false, error: e.message, code: e.code });
    }
    return next(e);
  }
});

router.post('/collect-all', async (req, res, next) => {
  try {
    if (isSchedulerRunning()) {
      return res.status(409).json({
        ok: false,
        error: '定时采集任务正在执行，请稍候重试',
        code: 'SCHEDULER_BUSY'
      });
    }
    const monthArg = validateMonth(req.query.month || req.body?.month);
    const results = await collector.collectAll(monthArg || undefined);
    cache.clear();
    res.json({ ok: true, data: results });
  } catch (e) {
    return next(e);
  }
});

// -------- CRP 浏览器状态 --------
router.get('/crp/status', (req, res) => {
  try {
    const crp = require('../crp');
    const browserStatus = crp.browser.getStatus();
    const available = crp.browser.checkBrowserAvailable();
    res.json({
      ok: true,
      data: {
        ...browserStatus,
        ...available
      }
    });
  } catch (e) {
    res.json({
      ok: true,
      data: { connected: false, available: false, reason: e.message }
    });
  }
});

// CRP 可用性检测（发送测试请求验证认证状态）
router.get('/crp/check', async (req, res, next) => {
  try {
    const crpClient = require('../crp/crpClient');
    const result = await crpClient.checkAvailability();
    res.json({ ok: true, data: result });
  } catch (e) {
    return next(e);
  }
});

// CRP 浏览器初始化（手动触发）
router.post('/crp/init', async (req, res, next) => {
  try {
    const crp = require('../crp');
    const status = crp.browser.checkBrowserAvailable();
    if (!status.available) {
      return res.json({ ok: false, error: `浏览器不可用: ${status.reason}` });
    }
    await crp.browser.getOrCreateBrowser();
    res.json({ ok: true, data: crp.browser.getStatus() });
  } catch (e) {
    return next(e);
  }
});

// -------- 任务日志 --------
router.get('/logs', (req, res, next) => {
  try {
    const limit = validateLimit(req.query.limit, { min: 1, max: 500, fallback: 100 });
    res.json({ ok: true, data: db.listLogs(limit) });
  } catch (e) {
    return next(e);
  }
});

// -------- 资源异动（buy-flow/list） --------
router.get('/buy-flows', async (req, res, next) => {
  try {
    const env = {
      YUNXIAO_API_BASE_URL: process.env.YUNXIAO_API_BASE_URL || 'http://api.yunxiao.vstation.woa.com',
      YUNXIAO_APPKEY: process.env.YUNXIAO_APPKEY || '',
      YUNXIAO_TOKEN: process.env.YUNXIAO_TOKEN || ''
    };
    const pageSize = validateLimit(req.query.pageSize, { min: 5, max: 100, fallback: 50 });
    const maxRecords = validateLimit(req.query.maxRecords, { min: 10, max: 500, fallback: 200 });
    const result = await buyflowSvc.fetchBuyFlows({ env, pageSize, maxRecords });
    res.json({ ok: true, data: result });
  } catch (e) {
    return next(e);
  }
});

// -------- 运营健康指标（operation-metrics/history） --------
router.get('/operation-metrics', async (req, res, next) => {
  try {
    const env = {
      YUNXIAO_API_BASE_URL: process.env.YUNXIAO_API_BASE_URL || 'http://api.yunxiao.vstation.woa.com',
      YUNXIAO_APPKEY: process.env.YUNXIAO_APPKEY || '',
      YUNXIAO_TOKEN: process.env.YUNXIAO_TOKEN || ''
    };
    const days = validateLimit(req.query.days, { min: 7, max: 365, fallback: 90 });
    const result = await opMetricsSvc.fetchOperationMetrics({ env, days });
    res.json({ ok: true, data: result });
  } catch (e) {
    return next(e);
  }
});

// -------- 数据源信息（前端展示当前数据源状态） --------
router.get('/data-source-info', (req, res) => {
  const mock = String(process.env.USE_MOCK || 'true').toLowerCase() === 'true';
  let crpAvailable = false;
  try {
    const crpClient = require('../crp/crpClient');
    const status = crpClient.checkBrowserAvailable();
    crpAvailable = status.available;
  } catch {
    /* CRP 模块不可用 */
  }

  const hasYunxiaoToken = !!(process.env.YUNXIAO_TOKEN && process.env.YUNXIAO_APPKEY);

  const adapters = listAdapters().map((a) => {
    let sourceType = 'mock';
    let sourceLabel = '模拟数据';
    let sourceNote = '';

    if (!mock && hasYunxiaoToken && ['gpu', 'cpu', 'bare_metal', 'cos', 'cbs'].includes(a.id)) {
      if (crpAvailable && ['gpu', 'cpu'].includes(a.id)) {
        sourceType = 'crp';
        sourceLabel = 'CRP 存量';
        sourceNote = '计费用量/实新值（最准确）';
      } else if (['cos', 'cbs'].includes(a.id)) {
        sourceType = 'yunxiao-active';
        sourceLabel = 'CVM 关联活跃量';
        sourceNote = '云霄 top-active CVM（间接关联）';
      } else {
        sourceType = 'yunxiao-active';
        sourceLabel = '活跃使用量';
        sourceNote = '云霄 top-active（约为存量的 25%）';
      }
    } else if (!mock && a.id === 'gpu' && crpAvailable) {
      sourceType = 'crp';
      sourceLabel = 'CRP 存量';
    }

    return {
      id: a.id,
      name: a.name,
      unit: a.unit,
      category: a.category,
      color: a.color,
      sourceType,
      sourceLabel,
      sourceNote
    };
  });

  res.json({
    ok: true,
    data: {
      mock,
      crpAvailable,
      yunxiaoConfigured: hasYunxiaoToken,
      adapters
    }
  });
});

// 暴露给测试 / index.js 复用
router._validators = { ERROR_CODES, ValidationError };

module.exports = router;
