/** 大数据计算消耗适配器（单位：CU·H） */
const axios = require('axios');
const { normalizeCustomer, generateMockConsumption, isBlacklistedCustomer, isEduDept2Customer } = require('./_common');

module.exports = {
  id: 'bigdata',
  name: '大数据',
  unit: 'CU·H',
  category: 'bigdata',
  color: '#6366f1',

  async fetchConsumption({ month, env, mock }) {
    if (mock || !env.BIGDATA_API_URL) {
      return generateMockConsumption('bigdata', month, { baseTotal: 240000, customerCount: 26 });
    }
    const { data } = await axios.get(env.BIGDATA_API_URL, {
      params: { month },
      headers: { 'X-API-Key': env.BIGDATA_API_KEY },
      timeout: 30000
    });
    const list = Array.isArray(data?.items) ? data.items : [];
    return list
      .map((it) => ({
        customer: normalizeCustomer(it.customer || it.appName || it.tenant),
        value: Number(it.cuHours || it.value) || 0,
        app_id: it.appId ? String(Math.round(Number(it.appId))) : null,
        source: 'api'
      }))
      .filter((r) => r.value > 0 && isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer, r.app_id));
  }
};
