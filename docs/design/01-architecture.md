# 系统架构设计

## 1. 总体架构

```
            ┌───────────────────────────────────────────────┐
            │            浏览器（H5 · Vue 3）                │
            │  ProductTabs  OverviewCards  QuadDashboard     │
            │  Top10Donut   CompareTable   AnomalyPanel      │
            └────────────────────┬──────────────────────────┘
                                 │  /api/*
                                 ▼
            ┌───────────────────────────────────────────────┐
            │          Express 后端（Node.js）               │
            │                                               │
            │  ┌────────────┐  ┌────────────────────────┐   │
            │  │  routes/    │  │   services/           │   │
            │  │ overview    │  │ aggregator (TOP N)    │   │
            │  │ top         │  │ trend                 │   │
            │  │ compare     │  │ anomaly (3σ)          │   │
            │  │ anomaly     │  │ cache (in-mem, 5min)  │   │
            │  │ collect     │  └────────────────────────┘   │
            │  └────────────┘                                │
            │         │                                      │
            │         ▼                                      │
            │  ┌─────────────────────────────────────────┐   │
            │  │         adapters/ （统一接口）            │   │
            │  │  gpu · cpu · cos · cbs · trtc · tokens  │   │
            │  │  bigdata · mock                         │   │
            │  └─────────────────────────────────────────┘   │
            │         │                                      │
            │         ▼                                      │
            │  ┌─────────────────────────────────────────┐   │
            │  │  SQLite (better-sqlite3)                │   │
            │  │  consumption_monthly / _daily           │   │
            │  │  task_logs / products                   │   │
            │  └─────────────────────────────────────────┘   │
            │                                               │
            │  scheduler（node-cron 自实现）—— 每天 02:00 采集 │
            └───────────────────────────────────────────────┘
                                 ▲
                                 │  每款产品的 Open API
                                 ▼
                     ┌──────────────────────┐
                     │  各云产品的 API 后台   │
                     └──────────────────────┘
```

## 2. 分层职责

### 2.1 前端（client/）

- **Vue 3 + Vite**，不引入 Vuex/Pinia（数据由 `composables` 管理，够用即可）
- 图表自绘 SVG（参考 `BusinessTab.vue`）而不是引入 ECharts，减少打包体积
- 通信层 `composables/useApi.js` 用 `fetch`，统一走 `/api` 前缀

### 2.2 后端（server/）

- **Express** 提供 REST API，单进程即可
- **services/** 做聚合：按客户分组、TOP N 排序、补零等
- **adapters/** 层是核心扩展点，每个文件导出 `{ id, name, unit, fetchConsumption }`
- **数据库** `better-sqlite3`（同步 API 足够；异步需求不高）

### 2.3 适配器契约（Adapter Contract）

```js
// server/adapters/<product>.js
module.exports = {
  id: 'gpu',           // 唯一 id
  name: 'GPU',         // 展示名
  unit: '卡',          // 展示单位
  category: 'compute', // compute / storage / media / ai / bigdata

  /**
   * 拉取指定月份的客户消耗数据
   * @param {object} ctx  { month: 'YYYY-MM', mock: boolean, env: {...} }
   * @returns {Promise<Array<{customer: string, value: number}>>}
   */
  async fetchConsumption(ctx) {
    // 调用真实 API 或返回 mock
    return [
      { customer: '客户A', value: 120 },
      { customer: '客户B', value: 90 }
    ]
  }
}
```

- 所有适配器的输出**必须**归一化到一个 `{customer, value}` 列表
- 客户名要统一清洗（去前缀、去尾部空格、长度 > 20 字截断）

## 3. 数据流

```
[Adapter.fetchConsumption]
        │
        ▼
[services/aggregator]  —— 清洗 + 排序 + TOP N
        │
        ├─► 写入 consumption_monthly（落盘）
        │
        └─► 返回给 API 层 —— 前端渲染
```

## 4. 缓存策略

| 层 | 实现 | TTL |
|---|---|---|
| 前端 | `localStorage` + 内存 | 页签切换直接读缓存；手动点刷新失效 |
| 后端 | `services/cache.js` 的 Map | 5 分钟，key = `${product}:${month}` |
| 数据库 | SQLite 直接查询 | 不主动失效，每日 02:00 刷新 |

## 5. 为什么参考 yunxiao-agent

ResourceInsight 在以下方面**直接继承** yunxiao-agent：

| 维度 | 参考 yunxiao-agent | 本系统调整 |
|---|---|---|
| 配色 | `#8b5cf6` GPU / `#3b82f6` CPU / `#10b981` CBS / `#f59e0b` COS | 扩展 TRTC `#ec4899` / Tokens `#06b6d4` / BigData `#6366f1` |
| 四宫格布局 | BusinessTab.vue 的 `.biz-quad-dashboard` | 完全复用 |
| 对比表 | 同比/环比月份下拉 | 完全复用 |
| 月度变化 | 净增/新增/退回 | 抽象为"月度增量柱状图"（各产品通用） |
| 数据库 | `business_snapshots(month, category, customer, value)` | 更名 `consumption_monthly`，字段保持兼容 |
| 采集流程 | 一键采集（月度 + 当月 + 每日快照） | 完全复用 |

## 6. 部署视图

单进程部署（推荐内部环境）：

```
[Node 18+ 进程] ── 监听 :3100
     │
     ├── 托管 client/dist 静态资源
     ├── 提供 /api/* REST
     └── 后台 scheduler 定时采集
```

单容器 Dockerfile 见 `docs/delivery/01-deployment.md`。

## 7. 真实数据源接入（P1 阶段）

P1 阶段把 GPU / CPU 两款产品从 mock 切到云霄 Open API 真实数据源；其他 5 款产品仍保留 mock，留待 P2。

### 7.1 数据源分布

| 产品 | 数据源 | 接入阶段 |
|---|---|:---:|
| GPU | 云霄 Open API · `/insight/user-activity/top-active` | P1 |
| CPU | 云霄 Open API · 同上（用 `instanceCategory`/`instanceFamily` 区分） | P1 |
| COS / CBS / TRTC / Tokens / BigData | mock | P2 |

### 7.2 与适配器契约的关系

- 适配器统一契约 `fetchConsumption({month, env, mock})` **保持不变**，对前端 / services / scheduler 完全透明。
- 真实分支返回结构在 P0 `{customer, value}` 之上扩展为：
  ```ts
  { customer, value, appId?, uin?, instanceFamily?, region?, raw? }
  ```
  新增字段全部可选，mock 路径无需关心。

### 7.3 采集策略

- **T+1 批量落库**：每日 02:00 cron 触发 `services/collector.js`；月初 03:00 补跑上月。
- 实时直连**不采用**（异常检测的 6 月窗口必须依赖本地累积）。
- 单产品采集超时 30s；失败指数退避 1m / 3m / 9m，最多 3 次（与 PRD §1.6 一致）。

### 7.4 鉴权

- API Key 与 Token 通过 `.env` 注入：`YUNXIAO_APPKEY` / `YUNXIAO_TOKEN`，**严禁硬编码**（参见 03-non-functional §4 安全规范）。
- 认证方式：**SHA1 签名认证**（与 yunxiao-agent rubik API 同款）。每次请求自动生成 4 个 Header：
  - `appkey`：AppKey（如 `ak.EDU_TWO_RES_KEY`）
  - `timestamp`：Unix 秒级时间戳
  - `random`：随机整数
  - `signature`：`sha1(timestamp + random + token)` 的十六进制摘要
- **不是** `X-AppKey` + `X-Token` 简单头部传递（早期调研版本曾使用，已废弃）。
- `USE_MOCK=true` 是全局回滚开关，1 分钟内可切回 mock。

### 7.5 详细设计

变更管理与完整接入方案见：

- 调研报告：`docs/research/yunxiao-data-source-research.md`
- 变更：`openspec/changes/integrate-yunxiao-data-source/`
  - `proposal.md` 提案与风险
  - `design.md` 适配器实现 / 配置 / 迁移 / 重试
  - `tasks.md` 任务清单
