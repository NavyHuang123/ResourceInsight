# 技术设计：ResourceInsight P0

> **编写人**：huangnavy
> **日期**：2026-05-11
> **关联需求**：`./proposal.md`
> **关联架构**：`docs/design/01-architecture.md` / `02-api-design.md` / `03-database-design.md`

---

## 1. 技术方案概述

ResourceInsight P0 采用**单进程一体化部署**的轻量架构：Node.js (Express) + better-sqlite3 提供 REST API 与静态托管，Vue 3 (Vite) 构建的 SPA 通过 `/api` 前缀访问。核心扩展点是 **Adapter 契约**——每款云产品对应 `server/adapters/<id>.js` 单文件，导出统一的 `fetchConsumption({month, mock})` 异步方法，由 `services/collector.js` 统一调度入库。前端不引入 ECharts 等重型图表库，用自绘 SVG（参考 yunxiao-agent BusinessTab）控制包体。

整体走"**适配器 → 入库 → 聚合服务 → REST → SPA**"5 层管线，缓存仅在 services/cache.js（5 分钟内存 Map）层做，前端不缓存内容、仅缓存用户偏好。

---

## 2. 引用规范

本次开发遵循以下规范（位于 `docs/dev_standards/docs/dev_standards/`）：

| 规范 | 引用要点 |
|------|---------|
| `architecture/AI开发架构规范.md` | 7 阶段 AI-SDD 工作流；5 层验证门禁；变更管理目录约定 |
| `architecture/脚手架规范.md` | 目录结构（server/routes/services/adapters；client/components/composables） |
| `backend/API设计规范.md` | 统一 `/api/v1/` 前缀（**本期沿用历史 `/api/`，不破坏存量**）；统一响应壳；HTTP 状态码语义 |
| `backend/数据层设计规范.md` | 参数化 SQL；Repository 风格封装；UNIQUE 约束 + 必要索引 |
| `backend/性能优化规范.md` | 缓存层 5 分钟 TTL；批量 upsert 用 transaction |
| `frontend/前端架构规范.md` | Composition API + composables；不引入状态库；UI 组件单文件 < 300 行 |
| `devops/安全开发规范.md` | **P0 红线**：100% 参数化 SQL；密钥 `.env` 注入；日志脱敏；`.env` 入 `.gitignore` |
| `devops/CICD流水线规范.md` | L0 lint/format → L1 unit (≥60%) → L2 集成 → L4 部署冒烟 |
| `quality/代码审查规范.md` | AI 生成代码必查清单：import / 类型 / 错误处理 / 资源释放 / 边界 |
| `quality/test/01-单元测试规范.md` | FIRST 原则 + AAA 模式；Mock 仅 Mock 外部边界；Table-Driven |

---

## 3. API 设计

### 3.1 响应壳（重要 —— 与现有 02-api-design.md 的偏差说明）

**当前代码实现统一返回**：
```json
{ "ok": true, "data": <payload> }   // 成功
{ "ok": false, "error": "...", "code": "OPTIONAL_CODE" }   // 失败
```

`docs/design/02-api-design.md` 中的示例直接返回扁平对象（如 `{product, total, ...}`），与代码不符。**以代码为准**，本期 design.md 锁定 `{ok, data|error}` 壳层，并在归档时同步修正 02-api-design.md。

### 3.2 完整端点表（基线 + 本期补完）

| # | 方法 | 路径 | 鉴权 | 状态 | 说明 |
|---|------|------|------|------|------|
| 1 | GET | `/api/health` | 否 | ✅ 已实现 | 健康检查 |
| 2 | GET | `/api/products` | 否 | ✅ 已实现 | 产品列表（来自适配器） |
| 3 | GET | `/api/months/:product` | 否 | ✅ 已实现 | 该产品有数据的月份列表 |
| 4 | GET | `/api/overview/:product?month=YYYY-MM` | 否 | ✅ 已实现 | 总览卡片（4 数值） |
| 5 | GET | `/api/top/:product?month=&n=10` | 否 | ✅ 已实现 | TOP-N 客户 |
| 6 | GET | `/api/trend/:product?n=10` | 否 | ✅ 已实现 | 12 月折线（TOP-N + 其他 + 总量） |
| 7 | GET | `/api/monthly-change/:product` | 否 | ✅ 已实现 | 月度增量（环比/同比） |
| 8 | GET | `/api/compare/:product?months=&n=20` | 否 | ✅ 已实现 | 对比矩阵（多月 TOP-N） |
| 9 | GET | `/api/anomaly/:product?month=&n=20` | 否 | ✅ 已实现 | 3σ 异常列表 |
| 10 | GET | `/api/customer/:product?customer=` | 否 | ✅ 已实现 | 单客户跨月历史（下钻） |
| 11 | GET | `/api/export/:product` | 否 | ✅ 已实现 | CSV 导出（P1） |
| 12 | POST | `/api/collect/:product` | 否 | ✅ 已实现 | 单产品采集 |
| 13 | POST | `/api/collect-all` | 否 | ✅ 已实现 | 全产品采集 |
| 14 | GET | `/api/logs?limit=100` | 否 | ✅ 已实现 | 任务日志（最近 N 条） |

> 本期 P0 范围内**无新增端点**。设计目标改为：补齐输入校验、统一错误码、增加单元/集成测试覆盖。

### 3.3 输入校验规则（本期补强）

所有路由层都要按下表校验，违反返回 400 + 错误码：

| 参数 | 类型 | 校验 | 错误码 |
|------|------|------|--------|
| `:product` | string | 必须 ∈ 适配器注册表 | `UNKNOWN_PRODUCT` |
| `month` | string | `/^\d{4}-(0[1-9]\|1[0-2])$/` | `INVALID_MONTH` |
| `n` / `limit` | int | 1 ≤ n ≤ 50 | `INVALID_RANGE` |
| `customer` | string | trim 后 1~64 字符 | `INVALID_CUSTOMER` |
| `months`（compare） | string | 逗号分隔，每段满足月份正则；2~5 段 | `INVALID_MONTHS` |
| body.mode（collect） | string | ∈ {current, history, daily} | `INVALID_MODE` |

**实现位置**：抽到 `server/routes/_validators.js`，所有路由前置 `validate(...)` 中间件。

### 3.4 请求/响应示例

#### GET `/api/overview/gpu?month=2026-05`

**Response 200**：
```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "name": "GPU",
    "unit": "卡",
    "color": "#8b5cf6",
    "month": "2026-05",
    "total": 12345.67,
    "customers": 87,
    "mom": { "rate": 4.5, "delta": 532.1 },
    "yoy": { "rate": 38.2, "delta": 3411.0 },
    "topShare": 63.51,
    "topN": [{ "rank": 1, "customer": "客户A", "value": 3200, "ratio": 25.93 }, ...],
    "otherValue": 4500.32
  }
}
```

**Response 400（产品不存在）**：
```json
{ "ok": false, "error": "unknown product", "code": "UNKNOWN_PRODUCT" }
```

#### POST `/api/collect/gpu`

**Request**：`{ "month": "2026-05" }`

**Response 200**：
```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "month": "2026-05",
    "records": 87,
    "source": "mock",
    "durationMs": 124
  }
}
```

---

## 4. 数据库设计

### 4.1 表结构（已存在，无变更）

详见 `docs/design/03-database-design.md` §2。本期不修改 schema，仅在 design.md 锁定 4 张表的 SQL 与索引。

### 4.2 关键 SQL（参数化，已落代码）

```sql
-- 月度 upsert（事务批量）
INSERT INTO consumption_monthly (product, month, customer, value)
VALUES (?, ?, ?, ?)
ON CONFLICT(product, month, customer) DO UPDATE SET
  value = excluded.value,
  updated_at = CURRENT_TIMESTAMP;

-- TOP-N 查询
SELECT customer, value FROM consumption_monthly
WHERE product = ? AND month = ?
ORDER BY value DESC;

-- 客户最近 N 月历史（异常检测用）
SELECT month, value FROM consumption_monthly
WHERE product = ? AND customer = ? AND month <= ?
ORDER BY month DESC LIMIT ?;
```

### 4.3 客户名规范化（应用层强制）

```js
// server/database.js upsertMonthlyBatch 内
const normalized = rows.map(r => ({
  product: String(r.product),
  month:   String(r.month),
  customer: String(r.customer).trim().slice(0, 64),  // 关键：TRIM + 截断
  value:   Number(r.value) || 0
}));
```

> **不在 DB 层强约束长度**（兼容历史数据），由应用层入库时强制。

### 4.4 索引使用核对

| 查询模式 | 命中索引 |
|---------|---------|
| `WHERE product=? AND month=?` | `idx_cm_product_month` |
| `WHERE product=? AND customer=?` | `idx_cm_product_cust` |
| `GROUP BY month WHERE product=?` | `idx_cm_product_month` |

---

## 5. 前端组件设计

### 5.1 组件树

```
App.vue
├── HeaderBar.vue
│   ├── ProductTabs.vue        ← 7 个产品切换
│   ├── MonthSelector.vue      ← 月份下拉
│   └── CollectButton.vue      ← 一键采集
├── OverviewCards.vue          ← 4 数值卡片
├── QuadDashboard.vue
│   ├── TrendChart.vue         ← 左上：12 月折线
│   ├── Top10Donut.vue         ← 右上：环形图
│   ├── MonthlyChangeBar.vue   ← 左下：增量柱状
│   └── AnomalyPanel.vue       ← 右下：异常列表
└── CompareTable.vue           ← 对比表（含合计与"其他"行）
```

### 5.2 状态管理（不用 Pinia/Vuex）

```js
// client/src/composables/useProduct.js
import { ref, computed, watch } from 'vue';

const currentProduct = ref(localStorage.getItem('lastProduct') || 'gpu');
const currentMonth = ref(null);  // null = 自动取最新月

watch(currentProduct, (v) => localStorage.setItem('lastProduct', v));

export function useProduct() {
  return { currentProduct, currentMonth };
}
```

```js
// client/src/composables/useApi.js
const BASE = '/api';

async function request(path, opts = {}) {
  const r = await fetch(`${BASE}${path}`, opts);
  const json = await r.json();
  if (!json.ok) throw new ApiError(json.error, json.code, r.status);
  return json.data;
}

export const api = {
  health:        () => request('/health'),
  products:      () => request('/products'),
  months:        (p) => request(`/months/${p}`),
  overview:      (p, month) => request(`/overview/${p}${month ? `?month=${month}` : ''}`),
  top:           (p, month, n=10) => request(`/top/${p}?n=${n}${month ? `&month=${month}` : ''}`),
  trend:         (p, n=10) => request(`/trend/${p}?n=${n}`),
  monthlyChange: (p) => request(`/monthly-change/${p}`),
  compare:       (p, months, n=20) => request(`/compare/${p}?n=${n}&months=${months.join(',')}`),
  anomaly:       (p, month) => request(`/anomaly/${p}${month ? `?month=${month}` : ''}`),
  collect:       (p, body) => request(`/collect/${p}`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body||{}) }),
};

class ApiError extends Error { constructor(m, code, status){ super(m); this.code=code; this.status=status; } }
```

### 5.3 SVG 图表通用约定

- 所有图表组件接受 `{ width, height, data, color }` props
- 内部用 `viewBox="0 0 W H"`，外层 `<svg width="100%" height="auto">` 实现自适应
- hover tooltip 用 `<g>` 跟随 + 透明 hit-area 矩形
- 不依赖第三方图表库（包体目标 < 200KB gzip）

### 5.4 错误与空状态

| 状态 | 表现 |
|------|------|
| 加载中 | 骨架屏（灰色矩形 + shimmer） |
| API 失败 | 红色 toast + 组件内"加载失败，点击重试"按钮 |
| 数据为空 | 友好占位（图标 + "暂无数据"） |
| 数据不足（趋势图 < 2 月） | "数据不足以绘制趋势" |

---

## 6. 适配器契约

### 6.1 接口

```js
// server/adapters/<id>.js
module.exports = {
  id: 'gpu',
  name: 'GPU',
  unit: '卡',
  category: 'compute',
  color: '#8b5cf6',

  /**
   * @param {object} ctx
   * @param {string} ctx.month  YYYY-MM
   * @param {boolean} ctx.mock  true 时返回 mock 数据
   * @param {object} ctx.env    透传 process.env（仅读密钥）
   * @returns {Promise<Array<{customer:string, value:number}>>}
   */
  async fetchConsumption(ctx) { /* ... */ }
};
```

### 6.2 Mock 与真实模式切换

- 全局开关 `USE_MOCK=true|false`（`.env`）
- 单产品开关 `USE_MOCK_GPU=true` 优先级高于全局
- `USE_MOCK=true` 时所有适配器走 `mock.js` 的伪随机数据生成器（参考 yunxiao-agent 现有实现）

### 6.3 错误处理

- 适配器 throw 的异常由 `services/collector.js` 捕获 → 写 `task_logs.level=error` → 不抛回路由层
- 路由层只看 `collector` 返回值的 `ok` 字段，单产品失败不影响其他

---

## 7. 安全考量（强制 P0）

| 项 | 实现 | 检验方式 |
|---|------|---------|
| **SQL 100% 参数化** | 全部用 `db.prepare(sql).run/.all/.get(params)`；不存在字符串拼接 | grep 正则扫描 `prepare\(.*\$\{` 应为 0 |
| **密钥管理** | `.env` 仅在 `process.env` 读；`.env.example` 列出所有变量名（值留空）；`.gitignore` 包含 `.env` | git 检查 + CI 上 git-secrets 扫描 |
| **日志脱敏** | 工具函数 `maskSecret(s) = s.slice(0,4) + '***'`；写日志前对 token/key/secret 字段调用 | 单元测试覆盖该函数 |
| **输入校验** | `_validators.js` 中间件 + 白名单 + 范围；不信任 query/body/params 任何字段 | 集成测试覆盖错误场景 |
| **CORS** | `cors()` 默认全开（内网部署）；上生产前白名单 origin | 部署清单检查 |
| **依赖漏洞** | `npm audit --production` 在 CI 阶段执行，high/critical 阻断 | CI |
| **资源限制** | `express.json({ limit: '1mb' })` 已限制；CSV 导出大客户产品时分批流式输出 | code review |

### 7.1 输入校验示例

```js
// server/routes/_validators.js
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function validateMonth(month) {
  if (month != null && !MONTH_RE.test(String(month))) {
    const e = new Error('invalid month'); e.status = 400; e.code = 'INVALID_MONTH';
    throw e;
  }
}

function validateProduct(req, res, next) {
  const a = require('../adapters').getAdapter(req.params.product);
  if (!a) return res.status(400).json({ ok:false, error:'unknown product', code:'UNKNOWN_PRODUCT' });
  next();
}
```

---

## 8. 缓存策略

### 8.1 后端缓存

```js
// server/services/cache.js（已实现）
const map = new Map();   // key -> { value, expireAt }
const TTL = 5 * 60 * 1000;

function get(key) {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expireAt) { map.delete(key); return null; }
  return hit.value;
}
function set(key, value) { map.set(key, { value, expireAt: Date.now() + TTL }); }
function clear() { map.clear(); }
```

**接入点**：`overview / top / trend / compare / anomaly` 5 个查询型路由，key = `${endpoint}:${product}:${JSON.stringify(query)}`。

**失效**：`POST /api/collect/*` 成功后调用 `cache.clear()`（已实现）。

### 8.2 前端缓存

- 仅 `localStorage.lastProduct`（用户偏好）；
- 不缓存接口数据（避免客户名/数值与采集后不一致）。

---

## 9. 性能优化

| 路径 | 优化点 | 目标 |
|------|--------|------|
| API 查询 | 5 分钟内存缓存 | P95 ≤ 50ms（命中） |
| API 查询 | DB 索引覆盖（已有 2 索引） | P95 ≤ 500ms（穿透） |
| 批量入库 | `db.transaction(fn)` 包裹 | 1 万行 < 300ms |
| 前端首屏 | Vite 默认代码分割 + tree-shake | bundle < 200KB gzip |
| 前端图表 | SVG 自绘 + viewBox 自适应 | 无 ECharts 依赖 |
| 一键采集 | `Promise.allSettled` 并发 7 产品 | 总耗时 ≤ max(单产品) + 1s |

---

## 10. 测试策略

### 10.1 单元测试（vitest）

| 模块 | 关键场景 | 用例数（目标） |
|------|---------|--------------|
| `services/aggregator.js` | TOP-N 排序、"其他"聚合、并列值稳定排序 | 8 |
| `services/anomaly.js` | 3σ 正常/突增/骤降/样本不足/σ=0 | 7 |
| `services/cache.js` | 命中/过期/clear | 4 |
| `services/collector.js` | 单产品成功/失败/超时 | 5（mock 适配器） |
| `database.js` | 客户名 trim/截断/upsert 幂等 | 6 |
| `routes/_validators.js` | 各参数白名单 + 范围 | 12 |
| `adapters/mock.js` | 月份生成 + 客户分布 | 3 |

**覆盖率门禁**：≥ 60%（CI 阻断）；目标 75%。

### 10.2 集成测试（supertest）

对 14 个 REST 端点的"happy path + 主要异常"做契约测试，每端点 ≥ 2 用例 → 共 ≥ 28 用例。

### 10.3 E2E（可选，本期不做）

P1 阶段引入 Playwright 跑 5 个核心用户流程。

---

## 11. 部署与运维

### 11.1 环境变量

```
PORT=3100
USE_MOCK=true
DB_PATH=./data/resource_insight.db
LOG_LEVEL=info

# 各产品密钥（USE_MOCK=false 时必填）
GPU_API_KEY=
CPU_API_KEY=
COS_API_KEY=
CBS_API_KEY=
TRTC_API_KEY=
TOKENS_API_KEY=
BIGDATA_API_KEY=
```

### 11.2 启动命令

```bash
# 开发
npm run dev

# 生产（单进程托管前后端）
npm run build && npm start
```

### 11.3 部署后冒烟（L4）

```bash
curl -fsS http://localhost:3100/api/health
# 期望：{"ok":true,"ts":"...","productsCount":7,"rows":>0}

curl -fsS http://localhost:3100/api/products | jq '.data | length'
# 期望：7

curl -fsS http://localhost:3100/api/overview/gpu
# 期望：data.total > 0
```

---

## 12. 替代方案（已淘汰）

| 方案 | 为何不选 |
|------|---------|
| Pinia 状态管理 | 仅 1 个全局变量（currentProduct），不值得引入 |
| ECharts | 包体大（> 800KB），自绘 SVG 完全够用 |
| PostgreSQL | 数据量级 < 1 千万行，SQLite 单文件部署更简单 |
| Jest 测试框架 | vitest 与 Vite 同源，配置零成本 |
| Nest.js 后端框架 | Express 已够用，避免过度抽象 |

---

## 13. 开放问题（待评审会议关闭）

1. **`/api/v1/` 前缀**：当前 `/api/`，是否本期切到 `/api/v1/`？建议 P0 不切（破坏前端），P2 引入版本化。
2. **真实云 API 接入顺序**：先 GPU 还是 CPU？取决于 API 文档完备度。
3. **CSV 导出大客户产品**：超 10 万行时是否需要分批流式？建议 P1 决定。

---

> **下一步**：参见 `tasks.md`（任务拆解）。
