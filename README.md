# ResourceInsight · 云产品资源消耗洞察分析系统

> 面向多款云产品的 **TOP 10 高消耗客户** 深度分析平台，参考 `yunxiao-agent` 的"消耗分析"模块实现。

## 一、项目概览

| 项 | 说明 |
|---|---|
| 目标 | 对 GPU / CPU / COS / CBS / TRTC / Tokens / BigData 等云产品，按客户维度做 TOP 10 消耗洞察（趋势、占比、异常波动、同比/环比） |
| 前端 | Vue 3 + Vite 构建的单页 H5，支持桌面与移动端 |
| 后端 | Node.js (Express) + SQLite，统一的"产品适配器"抽象层，便于接入任意产品 API |
| 参考基准 | `../yunxiao-agent/client/src/components/BusinessTab.vue` + `../yunxiao-agent/server/routes/businessRoutes.js` |

## 二、目录结构

```
ResourceInsight/
├── README.md                   本文件
├── docs/
│   ├── requirements/           需求文档（PRD、用户故事、非功能性）
│   ├── design/                 设计文档（架构、数据库、API）
│   └── delivery/               交付文档（部署、操作、维护）
├── server/                     Node.js 后端
│   ├── index.js                入口
│   ├── database.js             SQLite + 建表
│   ├── routes/                 REST API
│   ├── adapters/               各云产品 API 适配器（GPU/CPU/COS/CBS/TRTC/Tokens/BigData）
│   ├── services/               聚合 / TOP10 / 异常检测 / 趋势
│   └── scheduler.js            定时采集 Job
├── client/                     Vue 3 前端 (Vite)
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   └── src/
│       ├── main.js  App.vue
│       ├── components/         ProductTabs / OverviewCards / TrendChart / Top10Donut / AnomalyPanel / CompareTable
│       └── composables/        useApi / useProduct / useCharts
├── package.json                根 workspace
└── .env.example                环境变量模板
```

## 三、快速启动

### 依赖

- Node.js ≥ 18（推荐 20 LTS，better-sqlite3 编译最稳定）
- npm ≥ 9
- macOS 需要 Xcode Command Line Tools（`xcode-select --install`）

### 安装 & 运行（开发模式）

```bash
cd ResourceInsight
cp .env.example .env          # ⚠️ 必须配置，见下方「环境变量」
npm install                   # 安装根依赖（后端）
cd client && npm install      # 安装前端依赖
cd ..

# 终端 A：启动后端
npm run server                # 默认 http://localhost:3100

# 终端 B：启动前端（带 /api 代理）
npm run client                # 默认 http://localhost:5174
```

### 生产构建

```bash
npm run build                 # 前端构建产物输出到 server/public
npm start                     # 启动单进程（后端 + 托管静态前端）
```

### 环境变量（`.env` 必填项）

从 `.env.example` 复制并填写：

| 变量 | 必填 | 说明 |
|------|:----:|------|
| `PORT` | 否 | 服务端口，默认 `3100` |
| `DB_PATH` | 否 | SQLite 文件路径，默认 `./data/resource_insight.db` |
| `USE_MOCK` | 否 | `true` 使用 mock 数据；`false` 使用真实 API（默认 `true`） |
| **`YUNXIAO_API_BASE_URL`** | **是**¹ | 云霄 API 地址 `http://api.yunxiao.vstation.woa.com` |
| **`YUNXIAO_APPKEY`** | **是**¹ | 云霄 AppKey（如 `ak.EDU_TWO_RES_KEY`） |
| **`YUNXIAO_TOKEN`** | **是**¹ | 云霄 Token（用于 SHA1 签名认证） |
| `YUNXIAO_INDUSTRY_DEPT` | 否 | 行业部门过滤，默认 `智慧行业二部` |
| `YUNXIAO_SALES_CHANNEL_DEPT` | 否 | 销售渠道过滤，默认 `智慧行业二部` |
| `CRP_BROWSER_CDP_PORT` | 否 | Chrome CDP 远程调试端口，默认 `9222` |
| `CRP_AUTO_INIT` | 否 | 启动时自动初始化 CRP 浏览器，默认 `false` |
| `SCHEDULER_ENABLED` | 否 | 定时采集开关，默认 `true` |
| `COLLECT_INTERVAL_MS` | 否 | 采集间隔（ms），默认 `21600000`（6 小时） |

> ¹ 仅在 `USE_MOCK=false` 时必填。认证方式为 SHA1 签名：`signature = sha1(timestamp + random + token)`，由代码自动生成。

### 数据源架构

GPU/CPU 适配器采用**三级降级**数据源链路：

```
CRP（crp.woa.com，Puppeteer + SmartGate mTLS）
 ↓ CRP 不可用时降级
云霄 OpenAPI（SHA1 签名认证，top-active 活跃量）
 ↓ 云霄凭证未配时降级
Mock（内置模拟数据，开发调试用）
```

- **CRP 模式**（最准确）：通过 Puppeteer 浏览器访问 crp.woa.com，获取"计费用量/实新值"存量数据。需本机有 Chrome + SmartGate 登录态。
- **云霄模式**：直连云霄 OpenAPI，获取"活跃使用量"（约为存量 25%）。
- **Mock 模式**：`USE_MOCK=true` 或无凭证时自动 fallback。

## 四、已覆盖的云产品

| 类别 | 产品 | 消耗指标 | 单位 | 数据源 |
|---|---|---|---|---|
| 计算 | GPU | GPU 卡数 | 卡 | `adapters/gpu.js` |
| 计算 | CPU | CPU 核数 | 核 | `adapters/cpu.js` |
| 存储 | COS | 对象存储占用 | PB | `adapters/cos.js` |
| 存储 | CBS | 云硬盘容量 | PB | `adapters/cbs.js` |
| 音视频 | TRTC | 音视频分钟数 | 万分钟 | `adapters/trtc.js` |
| AI | Tokens | 大模型调用 Token | 亿 | `adapters/tokens.js` |
| 大数据 | BigData | 计算任务消耗 | CU·H | `adapters/bigdata.js` |

> 新接入一款产品：在 `server/adapters/` 新增文件并在 `server/adapters/index.js` 注册即可。适配器统一契约详见 `docs/design/02-api-design.md`。

## 五、开发命令

```bash
npm run dev              # 前后端并发启动（需 concurrently）
npm test                 # 运行全量单元测试（vitest）
npm run test:cov         # 运行测试 + 覆盖率报告
npm run lint             # ESLint 静态检查
npm run lint:fix         # ESLint 自动修复
npm run format           # Prettier 格式化
npm run format:check     # Prettier 格式检查（CI 用）
npm run precommit        # 提交前门禁（lint + format + 安全扫描）
npm run smoke            # 冒烟测试（curl 验证部署可用性）
```

## 六、调度器

- **定时采集**：默认每 6 小时自动采集所有产品当月数据（`COLLECT_INTERVAL_MS` 可配）
- **月初补跑**：每月 1~3 日自动补跑上月完整数据，进程级去重
- **互斥锁**：定时采集进行中时，手动"一键采集"返回 409（`SCHEDULER_BUSY`）
- **指数退避**：采集失败后按 1m/3m/9m 间隔重试，3 次封顶
- **可观测性**：每次任务写 `task_logs`（started/done/failed + costMs + records）

## 七、产出物清单

- ✅ 需求文档：`docs/requirements/01-prd.md` / `02-user-stories.md` / `03-non-functional.md`
- ✅ 设计文档：`docs/design/01-architecture.md` / `02-api-design.md` / `03-database-design.md`
- ✅ 交付文档：`docs/delivery/01-deployment.md` / `02-user-manual.md` / `03-maintenance.md`
- ✅ 前端 H5：`client/` 下可运行的 Vite 项目，覆盖所有产品与交互
- ✅ 后端 API：覆盖总览、趋势、TOP10、对比、异常、数据采集
- ✅ 云霄真实数据接入：GPU / CPU 适配器已切换真实 API（CRP 优先 → 云霄 → mock 三级降级）
- ✅ 单元测试：9 个测试文件 174 用例（覆盖适配器/聚合/异常检测/缓存/校验/采集/调度）

## 八、License

内部学习用途，不对外发布。
