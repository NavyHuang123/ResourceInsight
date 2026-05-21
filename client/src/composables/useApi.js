/**
 * 简易 API 封装：基于 fetch
 */
const BASE = '/api';

async function request(path, options = {}) {
  const url = `${BASE}${path}`;
  const resp = await fetch(url, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${text || resp.statusText}`);
  }
  const json = await resp.json();
  if (json && json.ok === false) throw new Error(json.error || 'api error');
  return json.data;
}

export const api = {
  health: () => request('/health'),
  products: () => request('/products'),
  months: (product) => request(`/months/${product}`),
  overview: (product, month) => request(`/overview/${product}${month ? `?month=${month}` : ''}`),
  top: (product, params = {}) => {
    const q = new URLSearchParams();
    if (params.month) q.set('month', params.month);
    if (params.n) q.set('n', params.n);
    return request(`/top/${product}?${q.toString()}`);
  },
  trend: (product, n = 10) => request(`/trend/${product}?n=${n}`),
  monthlyChange: (product) => request(`/monthly-change/${product}`),
  compare: (product, months, n = 10) => {
    const q = new URLSearchParams();
    if (months && months.length) q.set('months', months.join(','));
    q.set('n', n);
    return request(`/compare/${product}?${q.toString()}`);
  },
  anomaly: (product, month, n = 20) => {
    const q = new URLSearchParams();
    if (month) q.set('month', month);
    q.set('n', n);
    return request(`/anomaly/${product}?${q.toString()}`);
  },
  customer: (product, customer) => request(`/customer/${product}?customer=${encodeURIComponent(customer)}`),
  collect: (product, month) => request(`/collect/${product}${month ? `?month=${month}` : ''}`, { method: 'POST' }),
  collectAll: (month) => request(`/collect-all${month ? `?month=${month}` : ''}`, { method: 'POST' }),
  logs: (limit = 50) => request(`/logs?limit=${limit}`),
  exportUrl: (product) => `${BASE}/export/${product}`,

  // CRP 浏览器状态
  crpStatus: () => request('/crp/status'),
  crpCheck: () => request('/crp/check'),
  crpInit: () => request('/crp/init', { method: 'POST' }),

  // 运营健康指标
  operationMetrics: (days = 90) => request(`/operation-metrics?days=${days}`)
};
