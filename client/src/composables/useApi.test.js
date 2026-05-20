// 任务 3.6.1：useApi.js 单元测试
// describe / it / expect / vi 由 vitest globals 自动注入
import { api } from './useApi.js';

/* ---- 公共 fetch mock 工具 ---- */
function mockFetchOk(data) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ ok: true, data })
  });
}

function mockFetchHttpError(status, statusText = 'Bad Request') {
  return vi.fn().mockResolvedValue({
    ok: false,
    status,
    statusText,
    text: () => Promise.resolve(`HTTP ${status}`)
  });
}

function mockFetchBizError(error, code) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ ok: false, error, code })
  });
}

/* ---- beforeEach / afterEach ---- */
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/* ---- 测试开始 ---- */
describe('useApi - request 封装', () => {
  it('成功请求解包 data', async () => {
    globalThis.fetch = mockFetchOk({ total: 42 });
    const result = await api.health();
    expect(result).toEqual({ total: 42 });
    expect(globalThis.fetch).toHaveBeenCalledOnce();
  });

  it('HTTP 错误抛出 Error（含 status 和 body）', async () => {
    globalThis.fetch = mockFetchHttpError(404, 'Not Found');
    await expect(api.health()).rejects.toThrow('HTTP 404');
  });

  it('业务错误（ok:false）抛出 Error（含 error message）', async () => {
    globalThis.fetch = mockFetchBizError('UNKNOWN_PRODUCT', 'UNKNOWN_PRODUCT');
    await expect(api.products()).rejects.toThrow('UNKNOWN_PRODUCT');
  });

  it('业务错误无 error 字段时使用默认 "api error"', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ok: false })
    });
    await expect(api.products()).rejects.toThrow('api error');
  });

  it('HTTP error 且 text() 失败时仍能抛出（包含 statusText）', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      text: () => Promise.reject(new Error('read failed'))
    });
    await expect(api.health()).rejects.toThrow('HTTP 500');
  });
});

describe('useApi - API 方法参数', () => {
  beforeEach(() => {
    globalThis.fetch = mockFetchOk([]);
  });

  it('api.months() 传入 product 拼接路径', async () => {
    await api.months('cvm');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/months/cvm', expect.any(Object));
  });

  it('api.overview() 无 month 时不带查询参数', async () => {
    await api.overview('cvm');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/overview/cvm', expect.any(Object));
  });

  it('api.overview() 有 month 时带 ?month=', async () => {
    await api.overview('cvm', '2026-04');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/overview/cvm?month=2026-04', expect.any(Object));
  });

  it('api.top() 构造 URLSearchParams', async () => {
    await api.top('cvm', { month: '2026-04', n: 5 });
    const url = globalThis.fetch.mock.calls[0][0];
    expect(url).toContain('/api/top/cvm');
    expect(url).toContain('month=2026-04');
    expect(url).toContain('n=5');
  });

  it('api.compare() months 用逗号连接', async () => {
    await api.compare('cvm', ['2026-03', '2026-04'], 10);
    const url = globalThis.fetch.mock.calls[0][0];
    expect(url).toContain('months=2026-03%2C2026-04');
    expect(url).toContain('n=10');
  });

  it('api.collect() 使用 POST 方法', async () => {
    await api.collect('cvm', '2026-04');
    const opts = globalThis.fetch.mock.calls[0][1];
    expect(opts.method).toBe('POST');
  });

  it('api.collectAll() 无 month 时不带查询参数', async () => {
    await api.collectAll();
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/collect-all', expect.any(Object));
  });

  it('api.collectAll() 有 month 时带 ?month=', async () => {
    await api.collectAll('2026-04');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/collect-all?month=2026-04', expect.any(Object));
  });

  it('api.exportUrl() 返回字符串而非 Promise', () => {
    const url = api.exportUrl('cvm');
    expect(url).toBe('/api/export/cvm');
    expect(typeof url).toBe('string');
  });

  it('api.anomaly() 构造正确 URL', async () => {
    await api.anomaly('cvm', '2026-04', 5);
    const url = globalThis.fetch.mock.calls[0][0];
    expect(url).toContain('/api/anomaly/cvm');
    expect(url).toContain('month=2026-04');
    expect(url).toContain('n=5');
  });

  it('api.customer() 对客户名 encodeURIComponent', async () => {
    await api.customer('cvm', '深圳ABC公司');
    const url = globalThis.fetch.mock.calls[0][0];
    expect(url).toContain('/api/customer/cvm');
    expect(url).toContain('customer=');
    // 不直接包含中文（已编码）
    expect(url).not.toContain('深圳ABC公司');
  });

  it('api.logs() 默认 limit=50', async () => {
    await api.logs();
    const url = globalThis.fetch.mock.calls[0][0];
    expect(url).toBe('/api/logs?limit=50');
  });
});
