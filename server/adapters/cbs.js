/** CBS 云硬盘消耗适配器（单位 PB） */
const axios = require('axios');
const { normalizeCustomer, generateMockConsumption, isBlacklistedCustomer, isEduDept2Customer } = require('./_common');

module.exports = {
  id: 'cbs',
  name: 'CBS',
  unit: 'PB',
  category: 'storage',
  color: '#10b981',

  async fetchConsumption({ month, env, mock }) {
    if (mock || !env.CBS_API_URL) {
      return generateMockConsumption('cbs', month, { baseTotal: 90, customerCount: 28 });
    }
    const { data } = await axios.get(env.CBS_API_URL, {
      params: { month },
      headers: { 'X-Secret-Id': env.CBS_SECRET_ID, 'X-Secret-Key': env.CBS_SECRET_KEY },
      timeout: 30000
    });
    const list = Array.isArray(data?.items) ? data.items : [];
    return list
      .map((it) => ({
        customer: normalizeCustomer(it.customer || it.appName || it.tenant),
        value: Number(it.sizePB || (it.sizeGB ? it.sizeGB / (1024 * 1024) : 0)) || 0,
        app_id: it.appId ? String(Math.round(Number(it.appId))) : null,
        source: 'api'
      }))
      .filter((r) => r.value > 0 && isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer, r.app_id));
  }
};
