/** 大模型 Tokens 消耗适配器（单位：亿） */
const axios = require('axios');
const { normalizeCustomer, generateMockConsumption, isBlacklistedCustomer, isEduDept2Customer } = require('./_common');

module.exports = {
  id: 'tokens',
  name: 'Tokens',
  unit: '亿',
  category: 'ai',
  color: '#06b6d4',

  async fetchConsumption({ month, env, mock }) {
    if (mock || !env.TOKENS_API_URL) {
      return generateMockConsumption('tokens', month, { baseTotal: 800, customerCount: 20 });
    }
    const { data } = await axios.get(env.TOKENS_API_URL, {
      params: { month },
      headers: { Authorization: `Bearer ${env.TOKENS_API_KEY}` },
      timeout: 30000
    });
    const list = Array.isArray(data?.items) ? data.items : [];
    return list
      .map((it) => ({
        customer: normalizeCustomer(it.customer || it.appName || it.tenant),
        value: Number(it.yiTokens || (it.tokens ? it.tokens / 1e8 : 0)) || 0,
        app_id: it.appId ? String(Math.round(Number(it.appId))) : null,
        source: 'api'
      }))
      .filter((r) => r.value > 0 && isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer, r.app_id));
  }
};
