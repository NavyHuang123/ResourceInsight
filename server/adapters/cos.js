/** COS 对象存储消耗适配器（单位 PB） */
const axios = require('axios');
const { normalizeCustomer, generateMockConsumption, isBlacklistedCustomer, isEduDept2Customer } = require('./_common');

module.exports = {
  id: 'cos',
  name: 'COS',
  unit: 'PB',
  category: 'storage',
  color: '#f59e0b',

  async fetchConsumption({ month, env, mock }) {
    if (mock || !env.COS_API_URL) {
      return generateMockConsumption('cos', month, { baseTotal: 120, customerCount: 25 });
    }
    const { data } = await axios.get(env.COS_API_URL, {
      params: { month },
      headers: { 'X-Secret-Id': env.COS_SECRET_ID, 'X-Secret-Key': env.COS_SECRET_KEY },
      timeout: 30000
    });
    const list = Array.isArray(data?.items) ? data.items : [];
    return list
      .map((it) => ({
        customer: normalizeCustomer(it.customer || it.bucket_owner || it.tenant),
        value: Number(it.sizePB || (it.sizeBytes ? it.sizeBytes / 1024 ** 5 : 0)) || 0,
        app_id: it.appId ? String(Math.round(Number(it.appId))) : null,
        source: 'api'
      }))
      .filter((r) => r.value > 0 && isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer, r.app_id));
  }
};
