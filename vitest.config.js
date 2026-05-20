/**
 * Vitest 配置（任务 3.1.3）
 *
 * - 仅跑后端测试：tests/**, server/** 下的 *.test.js
 * - 客户端测试由 client/vitest.config.js 单独管理
 * - 覆盖率门禁 60%（与 tasks.md L0 门禁一致）
 */
const { defineConfig } = require('vitest/config');

module.exports = defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['server/**/*.test.js', 'tests/**/*.test.js'],
    exclude: ['node_modules', 'client', 'dist'],
    coverage: {
      provider: 'v8',
      include: ['server/**/*.js'],
      exclude: [
        'server/**/*.test.js',
        'server/index.js', // 入口启动逻辑不强制覆盖
        'server/scheduler.js' // 进程级 setInterval 难以单测，单独按 createScheduler 计入
      ],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        lines: 60,
        statements: 60,
        functions: 60,
        branches: 50
      }
    },
    setupFiles: ['./tests/setup.js']
  }
});
