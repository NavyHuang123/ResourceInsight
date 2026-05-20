/**
 * 全局测试 setup
 * - 强制走 mock 模式，避免误打真实云霄
 * - 使用临时 SQLite 文件，避免污染开发数据
 */
const path = require('path');
const fs = require('fs');
const os = require('os');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ri-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.USE_MOCK = 'true';
process.env.SCHEDULER_ENABLED = 'false';
process.env.NODE_ENV = 'test';

// 清理：vitest 进程结束时删除临时目录
process.on('exit', () => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});
