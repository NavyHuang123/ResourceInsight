/**
 * 14 个 API 端点集成测试（任务 3.5.1）
 * 用 supertest 直接挂在 app 上，无需启动 listen
 *
 * 前置：tests/setup.js 已设置临时 DB；本文件先采集 1 个月 mock 数据保证有 rows
 */
const request = require('supertest');
const { app } = require('../../server/index');
const collector = require('../../server/services/collector');

const TEST_MONTH = '2095-06';

beforeAll(async () => {
  // 给所有产品准备 1 个月 mock 数据
  await collector.collectAll(TEST_MONTH);
});

describe('GET /api/health', () => {
  it('200 + ok=true', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.productsCount).toBeGreaterThan(0);
  });
});

describe('GET /api/products', () => {
  it('返回 7 个产品', async () => {
    const res = await request(app).get('/api/products');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.length).toBe(7);
    expect(res.body.data[0]).toHaveProperty('id');
    expect(res.body.data[0]).toHaveProperty('color');
  });
});

describe('GET /api/months/:product', () => {
  it('返回月份数组', async () => {
    const res = await request(app).get('/api/months/gpu');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data).toContain(TEST_MONTH);
  });
  it('未知产品返回 400 + UNKNOWN_PRODUCT', async () => {
    const res = await request(app).get('/api/months/unknown');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('UNKNOWN_PRODUCT');
  });
});

describe('GET /api/overview/:product', () => {
  it('返回总量 / 客户数 / TOP', async () => {
    const res = await request(app).get(`/api/overview/gpu?month=${TEST_MONTH}`);
    expect(res.status).toBe(200);
    expect(res.body.data.month).toBe(TEST_MONTH);
    expect(res.body.data.total).toBeGreaterThan(0);
    expect(res.body.data.customers).toBeGreaterThan(0);
  });
  it('错误 month 格式返回 400', async () => {
    const res = await request(app).get('/api/overview/gpu?month=bad');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_MONTH');
  });
});

describe('GET /api/top/:product', () => {
  it('返回 TOP-N + otherValue', async () => {
    const res = await request(app).get(`/api/top/gpu?month=${TEST_MONTH}&n=5`);
    expect(res.status).toBe(200);
    expect(res.body.data.top.length).toBeLessThanOrEqual(5);
    expect(res.body.data.otherValue).toBeGreaterThanOrEqual(0);
  });
  it('n 超出范围返回 400', async () => {
    const res = await request(app).get('/api/top/gpu?n=999');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_LIMIT');
  });
});

describe('GET /api/trend/:product', () => {
  it('返回月份 + series', async () => {
    const res = await request(app).get('/api/trend/gpu?n=3');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.months)).toBe(true);
    expect(Array.isArray(res.body.data.series)).toBe(true);
  });
});

describe('GET /api/monthly-change/:product', () => {
  it('返回 month / mom / yoy 列表', async () => {
    const res = await request(app).get('/api/monthly-change/gpu');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});

describe('GET /api/compare/:product', () => {
  it('指定 months 参数返回矩阵', async () => {
    const res = await request(app).get(`/api/compare/gpu?months=${TEST_MONTH}&n=3`);
    expect(res.status).toBe(200);
    expect(res.body.data.matrix).toBeDefined();
  });
  it('months 列表内非法格式返回 400', async () => {
    const res = await request(app).get('/api/compare/gpu?months=bad-month');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_MONTHS');
  });
});

describe('GET /api/anomaly/:product', () => {
  it('返回 items 列表', async () => {
    const res = await request(app).get(`/api/anomaly/gpu?month=${TEST_MONTH}&n=10`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.items)).toBe(true);
  });
});

describe('GET /api/customer/:product', () => {
  it('需要 customer 参数', async () => {
    const res = await request(app).get('/api/customer/gpu');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_CUSTOMER');
  });
  it('指定 customer 返回历史', async () => {
    // 先取一个真实存在的客户名
    const top = await request(app).get(`/api/top/gpu?month=${TEST_MONTH}&n=1`);
    const cust = top.body.data.top[0]?.customer;
    if (!cust) return;
    const res = await request(app).get(`/api/customer/gpu?customer=${encodeURIComponent(cust)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.customer).toBe(cust);
    expect(Array.isArray(res.body.data.values)).toBe(true);
  });
});

describe('GET /api/export/:product', () => {
  it('返回 CSV', async () => {
    const res = await request(app).get('/api/export/gpu');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/csv/);
    expect(res.text).toContain('month,customer,value,unit');
  });
});

describe('POST /api/collect/:product', () => {
  it('触发采集成功', async () => {
    const res = await request(app).post('/api/collect/bigdata').send({ month: '2095-07' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.product).toBe('bigdata');
  });
  it('未知产品 400', async () => {
    const res = await request(app).post('/api/collect/unknown');
    expect(res.status).toBe(400);
  });
});

describe('POST /api/collect-all', () => {
  it('批量采集成功', async () => {
    const res = await request(app).post('/api/collect-all').send({ month: '2095-08' });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});

describe('GET /api/logs', () => {
  it('返回最近日志', async () => {
    const res = await request(app).get('/api/logs?limit=5');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
  it('limit 越界 400', async () => {
    const res = await request(app).get('/api/logs?limit=99999');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_LIMIT');
  });
});
