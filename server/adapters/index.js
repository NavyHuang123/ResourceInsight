/**
 * 适配器注册中心
 * 新增产品只需 require 后添加到数组
 */
const adapters = [
  require('./gpu'),
  require('./cpu'),
  require('./bare_metal'),
  require('./cos'),
  require('./cbs'),
  require('./trtc'),
  require('./tokens'),
  require('./bigdata')
];

const byId = new Map();
for (const a of adapters) {
  if (byId.has(a.id)) throw new Error(`Duplicate adapter id: ${a.id}`);
  byId.set(a.id, a);
}

function listAdapters() {
  return adapters;
}
function getAdapter(id) {
  return byId.get(String(id));
}

module.exports = { listAdapters, getAdapter };
