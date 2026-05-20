/**
 * ResourceInsight 后端入口
 *  - 统一日志脱敏（authorization / cookie / api_key / token / signature）
 *  - 统一错误响应壳：{ ok:false, error, code }；4xx 不写日志，5xx 写日志
 */
const path = require('path');
const fs = require('fs');

// 加载 .env（轻量实现，不强依赖 dotenv 二进制包）
try {
  require('dotenv').config();
} catch {
  /* optional */
}

const express = require('express');
const cors = require('cors');

const routes = require('./routes');
const collector = require('./services/collector');
const { startScheduler } = require('./scheduler');
const db = require('./database');

const app = express();
const PORT = Number(process.env.PORT) || 3100;

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// ===== 敏感字段脱敏（请求/响应日志、错误日志） =====
const SECRET_KEYS = [
  'authorization',
  'cookie',
  'api_key',
  'apikey',
  'token',
  'x-token',
  'x-appkey',
  'signature' // SHA1 签名认证的签名值也需脱敏
];

/**
 * 把对象中所有 key 命中 SECRET_KEYS 的字符串值替换为 '***'
 * 仅做浅层 + 一层嵌套 headers/query/body 处理，避免深度递归带来开销
 */
function maskSecret(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = Array.isArray(obj) ? [] : {};
  for (const k of Object.keys(obj)) {
    const lower = k.toLowerCase();
    const v = obj[k];
    if (SECRET_KEYS.includes(lower)) {
      out[k] = '***';
    } else if (v && typeof v === 'object') {
      out[k] = maskSecret(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// 请求日志：URL + 方法 + 状态 + 耗时（不含 body，避免大 payload；如需 debug 可单独开关）
app.use((req, res, next) => {
  const t = Date.now();
  res.on('finish', () => {
    if (req.path.startsWith('/api')) {
      console.log(
        `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} ${Date.now() - t}ms`
      );
    }
  });
  next();
});

app.use('/api', routes);

// 静态前端
const clientDist = path.resolve(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^\/(?!api).*/, (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.type('html').send(`<!doctype html><meta charset="utf-8"/>
      <title>ResourceInsight</title>
      <body style="font-family:system-ui;padding:40px;max-width:720px;margin:auto">
        <h2>ResourceInsight Backend is running</h2>
        <p>前端未构建。请在项目根目录执行：</p>
        <pre>cd client &amp;&amp; npm install &amp;&amp; npm run build</pre>
        <p>或开发模式：</p>
        <pre>npm run dev</pre>
        <p>API 健康检查：<a href="/api/health">/api/health</a></p>
      </body>`);
  });
}

// 统一错误处理：识别 err.status / err.code，按 { ok, error, code } 输出
// 4xx 仅响应不写日志；5xx 写 stack 便于排障
app.use((err, req, res, _next) => {
  const status = Number(err && err.status) || 500;
  const code = (err && err.code) || (status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST');
  const message = (err && err.message) || 'internal error';

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, {
      code,
      message,
      query: maskSecret(req.query),
      stack: err && err.stack
    });
  }
  res.status(status).json({ ok: false, error: message, code });
});

async function main() {
  // 初始化 & 预热（仅首次启动且 mock 模式下预热 12 个月便于演示）
  const mock = String(process.env.USE_MOCK || 'true').toLowerCase() === 'true';
  const prewarmMonths = db.countAllRows() === 0 ? (mock ? 12 : 0) : 0;
  if (prewarmMonths > 0) {
    console.log(`[bootstrap] prewarming ${prewarmMonths} months of mock data...`);
  }
  await collector.bootstrap({ prewarmMonths });
  startScheduler();

  // CRP 浏览器初始化（可选，失败不阻断服务启动）
  if (String(process.env.CRP_AUTO_INIT || 'false').toLowerCase() === 'true') {
    try {
      const crp = require('./crp');
      const status = crp.browser.checkBrowserAvailable();
      if (status.available) {
        console.log('[CRP] 自动初始化浏览器连接…');
        await crp.browser.getOrCreateBrowser();
        console.log('[CRP] ✅ 浏览器初始化完成');
      } else {
        console.log(`[CRP] 跳过浏览器初始化: ${status.reason}`);
      }
    } catch (e) {
      console.warn(`[CRP] 浏览器初始化失败（不影响服务）: ${e.message}`);
    }
  }

  app.listen(PORT, () => {
    console.log(`\n  ResourceInsight listening at http://localhost:${PORT}`);
    console.log(`  Mock mode: ${mock}`);
    console.log(`  DB rows  : ${db.countAllRows()}`);
    console.log(`  Products : ${require('./adapters').listAdapters().length}\n`);
  });

  // 优雅关闭：清理 CRP 浏览器连接
  const cleanup = async () => {
    console.log('\n[shutdown] 清理资源…');
    try {
      const crp = require('./crp');
      await crp.browser.closeBrowser();
    } catch (_e) {
      /* ignore cleanup errors */
    }
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

// 仅在直接执行时启动 server；被 require 时（测试） 仅导出 app + 工具
if (require.main === module) {
  main().catch((e) => {
    console.error('[fatal]', e);
    process.exit(1);
  });
}

module.exports = { app, maskSecret };
