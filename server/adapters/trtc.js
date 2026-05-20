/** TRTC 音视频消耗适配器（单位：万分钟） */
const axios = require('axios');
const { normalizeCustomer, generateMockConsumption, isBlacklistedCustomer, isEduDept2Customer } = require('./_common');

module.exports = {
  id: 'trtc',
  name: 'TRTC',
  unit: '万分钟',
  category: 'media',
  color: '#ec4899',

  async fetchConsumption({ month, env, mock }) {
    if (mock || !env.TRTC_API_URL) {
      return generateMockConsumption('trtc', month, { baseTotal: 3500, customerCount: 22 });
    }
    const { data } = await axios.get(env.TRTC_API_URL, {
      params: { month, sdkAppId: env.TRTC_SDK_APPID },
      headers: { 'X-Secret-Key': env.TRTC_SECRET_KEY },
      timeout: 30000
    });
    const list = Array.isArray(data?.items) ? data.items : [];
    return list
      .map((it) => ({
        customer: normalizeCustomer(it.customer || it.appName || it.tenant),
        value: Number(it.minutesWan || (it.minutes ? it.minutes / 10000 : 0)) || 0,
        app_id: it.appId ? String(Math.round(Number(it.appId))) : null,
        source: 'api'
      }))
      .filter((r) => r.value > 0 && isEduDept2Customer(r.customer) && !isBlacklistedCustomer(r.customer, r.app_id));
  }
};
