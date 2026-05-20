/**
 * CRP 模块入口
 * 统一导出 CRP 浏览器管理和数据客户端
 */
module.exports = {
  browser: require('./crpBrowser'),
  client: require('./crpClient')
};
