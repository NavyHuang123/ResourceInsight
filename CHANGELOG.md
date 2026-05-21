# Changelog

本项目所有显著变更记录于此。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added
- 新增裸金属（BARE_METAL）适配器 `bare_metal.js`，利用云霄 top-active BARE_METAL 类别获取客户维度活跃量
- 新增 `/api/buy-flows` 路由，对接云霄 buy-flow/list API 获取平台级采购流数据
- 新增 `/api/data-source-info` 路由，前端可查询当前各产品的数据源状态
- 新增 `server/services/buyflow.js` 服务，处理采购流数据获取和规范化
- **新增运营健康指标功能**（P2 优先级）：
  - `server/services/operationMetrics.js` — 对接云霄 `/compass/operation-metrics/history` API，获取平台级日维度运营指标
  - `GET /api/operation-metrics?days=N` — 运营指标 API 端点，支持 7~365 天时间窗
  - `OperationMetrics.vue` — 前端运营指标面板组件，包含：
    - 4 个 KPI 卡片（健康分 / 售卖率 / SLA / 采购交付天数），含日环比趋势
    - 6 维指标趋势折线图（健康分 / 售卖率 / 活跃率 / SLA / 采购交付 / 迁移交付），Tab 切换
    - 资源库存概览（CPU 总量/库存/空闲/在线可用/预留空闲/库存池水位）
  - `useApi.js` 新增 `operationMetrics(days)` 方法
  - 指标覆盖：healthScore、sellRate、activity、sla、sellThroughRate、buyDeliveryDays、moveDeliveryDays、cpuTotal/Stock/Empty 等 20+ 字段
- 前端 RecentPurchases 组件接入真实 API 数据（buy-flow/list），自动 fallback 到 mock
- 前端 RecentPurchases 新增状态列（待处理/进行中/已完成/已取消）
- 前端 OverviewCards 根据数据源动态显示标签（活跃使用量/存量/模拟数据）及数据源标注

### Changed
- **COS 适配器改造**：从假 API（COS_API_URL）改为云霄 top-active CVM 模式，复用 CVM 客户维度活跃数据
- **CBS 适配器改造**：从假 API（CBS_API_URL）改为云霄 top-active CVM 模式，复用 CVM 客户维度活跃数据
- COS/CBS 单位从 PB 改为「核」（CVM 关联活跃量），数据源标注为"CVM 关联活跃量"
- 调研文档 v1.4：纠正 `/beacon/crp/product-summary-external-v2` 的数据结论
- 适配器注册中心新增裸金属适配器，产品映射配置新增 BARE_METAL/COS/CBS 配置
- yunxiao-product-mapping.json CPU 的 instanceCategory 从 "CPU" 修正为 "CVM"（与云霄 API 枚举一致）
- `/api/data-source-info` 路由新增 COS/CBS 的数据源标注支持

### Fixed
- 前端 RecentPurchases 数据源标注从"权限批复后切换"更新为实际连接状态

## [0.2.0] - 2026-05-20 · 云霄数据源集成 + CRP 优先架构

### Added (2026-05-20)
- **🔄 CRP 数据源接入（GPU/CPU 首选数据源）**：
  - **核心改造**：GPU/CPU 适配器从纯云霄 OpenAPI `top-active`（仅返回"活跃量"，约为存量 25%）升级为 **CRP 优先 → 云霄兜底 → mock** 三级数据源架构。CRP `crp.woa.com` 的 `getHistoricalScaleMonthlySliceTable` API 返回"计费用量/实新值"（存量数据），是最准确的客户维度资源消耗数据。
  - **新增 `server/crp/` 模块**：
    - `crpBrowser.js` — Puppeteer 浏览器池管理器，三级 Chrome 连接策略（CDP 复用 → 用户数据目录 → 临时目录），SmartGate/IOA 自动 mTLS 认证，无需手动管理 cookie
    - `crpClient.js` — CRP 数据客户端，封装 `queryGpuByCustomer()`、`queryCpuByCustomer()`、`queryMonthlyChange()` 等 API，含客户名归一化（CUSTOMER_MERGE_MAP：作业帮系/好未来系等子品牌归并）
    - `index.js` — 模块入口
  - **改写适配器**：`gpu.js` 和 `cpu.js` 均重写为 CRP 优先架构，保留完整的云霄 OpenAPI 降级路径
  - **新增 API 端点**：`GET /api/crp/status`（浏览器池状态）、`GET /api/crp/check`（可用性检测）、`POST /api/crp/init`（手动初始化浏览器）
  - **服务启动集成**：`CRP_AUTO_INIT=true` 时自动初始化浏览器，优雅关闭时清理连接
  - **依赖**：新增 `puppeteer-core: ^23.11.1`
  - **环境变量**：`.env.example` 新增 `CRP_BROWSER_CDP_PORT`、`CRP_AUTO_INIT`

- **🛡️ 统一客户黑名单机制（所有产品线共用）**：
  - 新增 `server/config/customer-blacklist.json`：3 个 AppID 精确匹配 + 12 个客户名关键词，与 yunxiao-agent `reservationUtils.js` 保持一致
  - `_common.js` 新增 `isBlacklistedCustomer(name, appId)` 函数：AppID 精确匹配 + 名称关键词子串匹配
  - **全部 7 个适配器**（GPU/CPU/COS/CBS/TRTC/Tokens/BigData）的真实数据分支均已接入白名单 + 黑名单双重过滤
  - 黑名单客户：深圳耐思人工智能、上海童泰信息科技、香港中文大学深圳研究院等

- **📊 前端 CRP 数据源状态指示灯**：
  - `AppHeader.vue` actions 区新增数据源状态徽章：四种状态色彩编码
    - 🟢 CRP（绿色）：CRP 已连接，使用最准确的存量数据
    - 🔵 CRP 就绪（蓝色）：浏览器可用，采集时自动连接
    - 🟡 云霄（橙色）：降级到云霄 OpenAPI 活跃量数据
    - ⚪ Mock（灰色）：离线或无后端连接
  - 点击徽章可重新检测 CRP 连接状态
  - `useApi.js` 新增 `crpStatus()`、`crpCheck()`、`crpInit()` 三个 API 方法
  - 按钮文案从「刷新数据」改为「数据采集」，与 PRD 一致

- **⏱️ 调度器增强（T-60/T-61/T-62）**：
  - **T-60 月初补跑**：`scheduler.js` 新增 `monthlyBackfill()` 函数，每次定时 tick 后自动检查是否处于月初窗口（1~3 日），如果是则补跑上月完整数据（`collectAll(previousMonth)`）。进程级去重（`_monthlyBackfillDone` Set）防止同一上月被重复补跑。失败不重试，下次 tick 时再次尝试。
  - **T-61 可观测性**：`tick()` 改为双阶段日志——开始时写 `auto-collect started [reason]`，结束时写 `auto-collect done/failed [reason] ok=N/M records=N costMs=N`，含成功记录数和耗时，便于运维定位问题。`monthlyBackfill()` 同理写 `monthly-backfill started/done/failed` 日志。
  - **T-62 互斥锁**：新增模块级 `_schedulerRunning` 标志 + `isSchedulerRunning()` 查询函数。`tick()` 和 `monthlyBackfill()` 执行期间设为 `true`（finally 恢复）。路由层 `POST /api/collect/:product` 和 `POST /api/collect-all` 在调用前检查此标记，若为 `true` 返回 `409 SCHEDULER_BUSY`（"定时采集任务正在执行，请稍候重试"）。
  - **代码优化**：`scheduler.js` 中 `collector` 和 `database` 均改为 lazy require，避免测试时触发 better-sqlite3 原生模块加载。
  - **单元测试**：新增 22 个用例（`scheduler.test.js`），覆盖 `previousMonth`、`isMonthStartWindow`、指数退避、月初补跑/去重/失败处理、可观测性日志格式、互斥锁生命周期、`scheduledRun` 综合流程。

### Changed (2026-05-20)
- **🔧 GPU 适配器 value 从"实例台数"修正为"GPU 卡数"**：
  - **问题**：原适配器 `VALUE_KEY='count'` 直接取 top-active API 的实例台数作为展示值，导致数据严重偏低（如作业帮 top-active 返回 236 台，实际 GPU 卡 ~1,888 张）。
  - **修复**：新增 `estimateGpuCardsPerInstance(family, avgCpu)` 函数，通过 `vmCpu/count` 得到每台平均核数，查 `gpu-card-mapping.json#cpuToGpuLookup` 推算每台 GPU 卡数，再 × 实例台数 = 总 GPU 卡数。三级兜底：cpuToGpuLookup 精确匹配 → HCCPNV/HCCPD 前缀 8 卡推断 → gpu-instance-catalog.json 卡型查找 → 1 卡保底。
  - **单位变更**：`gpu.unit` 从 `'台'` 改为 `'卡'`。
  - **测试**：新增 "GPU value = count × gpuPerInstance" 测试用例（GN10X count=42 vmCpu=3024 → avgCpu=72 → 8卡/台 → 336卡）；全量 25 项 GPU 测试通过。
  - **⚠️ 已知限制**：`top-active` 返回的是"活跃使用量"（约为存量的 25%），不是 CRP "实新值"（存量）。作业帮 CRP 实新值 ~7,294 卡 vs top-active 活跃量 ~1,888 卡。CRP 存量接口 `/beacon/crp/product-summary-external` 内部微服务 404 不可用，`/beacon/crp/product-summary-external-v2` 仅返回平台级库存（无客户维度）。待 CRP 接口修复后应切换数据源。
- **🔍 云霄 API 深度探测**：全面探测 CRP v1/v2、rubik、quota-crp、compass、stock-metrics 等 15+ 接口，确认当前无直接的"客户维度 GPU 存量"API。CRP v1 内部转发 `/cloud-demand-app/operation-view` 返回 404（微服务可能已下线或迁移）；CRP v2 返回 173 条全 CPU 机型的平台库存；rubik/order/crp/query 返回订单（非存量）。
- **🐛 修复 aggregateByCustomer 聚合首行 double-counting bug**：`_common.js#aggregateByCustomer()` 初始化时 `{ ...r }` 已包含 value，随后 `acc.value += r.value` 再次累加导致单行客户数据翻倍。修复：初始化时将 value/instance_count/relative_count 清零，确保所有值仅通过 `+=` 路径累加。影响范围：所有真实 API 场景（仅有 1 行数据的客户之前被计为 2 倍）。
- **GPU/CPU 适配器单元测试 100% 覆盖（T-33/T-34/T-42）**：
  - `gpu.test.js` 23 项用例：Mock 模式 3 项 + 分页 7 项（单页/多页/MAX_PAGES 50 页保护/空页/混合/时间窗/SHA1签名）+ 错误处理 7 项（401/400/timeout/BIZ/null/分页中断）+ 数据映射 4 项 + 元数据 4 项
  - `cpu.test.js` 23 项用例：Mock 模式 2 项 + 分页 4 项 + 错误处理 6 项 + 数据映射 5 项 + 元数据 4 项
  - Mock 策略：`vi.spyOn(axios, 'post')`（CJS 下最可靠）
- **p-limit 并发限流（T-52）**：`collectAll` 升级为 p-limit 并发受限模式（默认 CONCURRENCY=3），防止同时打满云霄 API rate limit。支持 `COLLECT_CONCURRENCY` 环境变量覆盖。
- **重试链与 task_logs 关联（T-53）**：新增 `collectOneWithRetry()`，最多 3 次指数退避重试（2s→4s→8s），每次重试写 task_logs（warn），最终失败写 error。COLLECT_BUSY/UNKNOWN_PRODUCT 不可重试直接抛出。

### Changed (2026-05-20 earlier)
- **🎉 GPU/CPU 真实数据采集端到端验证通过**：首次成功从云霄 OpenAPI 拉取真实业务数据并写入数据库，标志着项目从"mock 原型"迈入"真实数据可用"阶段。
  - GPU：2026-05 月 18 家客户 7,984 台（深势天津 71.5%、猿辅导 18.4%、作业帮 5.3%），耗时 3.8s
  - CPU：2026-05 月 40 家客户 10,860,301 核（北京大生 40.5%、外研在线 24.9%、小鹅通 12.3%），耗时 ~230s
  - GPU 13 个月历史数据（2025-05 ~ 2026-05）全部采集成功，趋势图完整可用
  - `.env` 已切换 `USE_MOCK=false`，配置云霄凭证
  - 字段完整性 100%：customer / value / app_id / uin / instance_family / region / source 全部有值
  - 验证脚本 `scripts/verify-yunxiao-gpu.js` + CPU 批量采集脚本 `scripts/collect-cpu-history.sh`
  - 样本数据存档 `tests/fixtures/yunxiao-gpu-sample.json` / `yunxiao-cpu-sample.json`
  - `integrate-yunxiao-data-source` 任务清单更新：P-1/P-2 Blocker 已解除，Phase 2 已完成 16/22 项
- **云霄 API 鉴权方式统一为 SHA1 签名认证**：确认云霄 OpenAPI 正确的认证方式为 SHA1 签名（`signature = sha1(timestamp + random + token)`，Header 传 `appkey / timestamp / random / signature`），而非早期调研的 `X-AppKey + X-Token` 简单头部传递。代码实现 `_common.js#yunxiaoHeaders()` 已于 P1 阶段使用正确方式；本次同步更新所有文档确保一致：
  - `docs/design/01-architecture.md` §7.4 鉴权
  - `docs/requirements/01-prd.md` §1.1 数据获取方式
  - `docs/research/yunxiao-data-source-research.md` TL;DR / §0 架构定位 / §2.1 基础信息 / §4.1 探测过程 / 附录 B curl 示例
  - `openspec/changes/integrate-yunxiao-data-source/design.md` §4 yunxiaoHeaders 代码
  - `openspec/changes/integrate-yunxiao-data-source/proposal.md` §三 / §八 决策清单
  - `openspec/changes/integrate-yunxiao-data-source/tasks.md` T-22 标记完成
  - `server/index.js` 敏感字段脱敏列表增加 `signature`
  - `CHANGELOG.md` / `README.md` 鉴权描述同步

### Verification (2026-05-18)
- **全量测试通过（Node 20.18.0）**：使用 Node 20.18.0 LTS 解决 better-sqlite3 编译问题，10 个后端测试文件 + 3 个前端测试文件 = 174 用例全部通过（此前 Node v25 下仅 106 用例可通过）。
- **P0 测试方案执行完毕（任务 6.1.1）**：自动化验证 228/228 用例通过，涵盖单元/集成/接口/安全/性能/静态门禁/冒烟。测试报告已产出：`openspec/archive/2026-05-16-p0-launch/test-report.md`。
- **安全 P0 全通过**：SQL 拼接扫描 0 命中、.env 不入仓、历史无泄露、npm audit 0 vulnerabilities、路径遍历 404、SQL 注入参数化拦截、并发采集 409 互斥锁。
- **性能 P0 全达标**：API P95 缓存命中 3.0ms（≤50ms）✅、穿透 4.2ms（≤500ms）✅、单产品采集 mock 59ms（≤3s）✅、7 产品并发 49ms（≤5s）✅、前端 bundle gzip ~50KB（<200KB）✅。
- **待人工验收**：功能 UI 交互 / 响应式 H5 / 移动端兼容性 / 验收会议签字（任务 6.2.1）。

### Added
- **L0 静态门禁（任务 4.1.x）**：配置 ESLint v10（flat config `eslint.config.js`）+ Prettier 3（`.prettierrc`）+ 安全扫描脚本（`scripts/precommit.sh`）。门禁包含 4 项检查：① ESLint 静态分析（0 error + 0 warning 才通过）；② Prettier 格式一致性（2空格/单引号/无尾逗号/行宽120）；③ SQL 拼接注入扫描（`db.prepare/run/exec/get/all` 中禁止 `${}` 模板拼接）；④ 硬编码敏感信息扫描。`package.json` 新增 `lint` / `lint:fix` / `format` / `format:check` / `precommit` 5 条 npm scripts。
- **ESLint 代码质量修复**：修复全量代码中 7 个 error + 6 个 warning（`preserve-caught-error` / `no-useless-assignment` / `no-undef setImmediate` / `no-unused-vars` catch 绑定 / 无用 `eslint-disable` 指令），统一 Prettier 格式化 34 个文件。
- **mock 适配器单元测试（任务 3.3.2）**：新增 `server/adapters/_common.test.js`（32 用例），覆盖 pseudoRandom / generateMockConsumption / normalizeCustomer / gpuCardModelOf / gpuCardCountOf / deriveGpuInstanceFamilies / yunxiaoTimeFmt / getCustomerName。
- **安全门禁通过（任务 4.2.1 + 4.3.1）**：`npm audit --production` 0 vulnerabilities；`git log --all -- .env` 无泄露记录。
- **API 文档同步（任务 1.3.1）**：`docs/design/02-api-design.md` 与实际 14 个端点的 `{ok, data}` 响应壳逐一对齐，补充错误码清单、空数据态示例、409 互斥锁响应等。
- **M2 前端任务评审**：确认 14 项前端任务（2.1~2.6）全部由现有 Vue 组件代码覆盖，从 ✅ 标记完成。
- **前端测试基础设施（任务 3.1.2）**：`client/package.json` 添加 vitest / @vue/test-utils / jsdom / @vitest/coverage-v8；新建 `client/vitest.config.js`（jsdom 环境 + vue 插件 + globals: true + 覆盖率门禁 60%）。
- **前端单元测试（任务 3.6.1~3.6.3）**：新增 3 个测试文件共 32 用例：
  - `useApi.test.js`（17 用例）：mock fetch 验证成功解包 / HTTP 错误 / 业务错误 / text() 失败回退 + 13 个 API 方法参数拼接正确性
  - `OverviewCards.test.js`（6 用例）：正常数据 5 卡片渲染 / YoY 缺失显示 "-" / null 空数据占位 / loading 透传 / 正负值颜色 / 零值灰色
  - `CompareTable.test.js`（9 用例）：正常渲染 / 空数据 / loading 骨架屏 / 搜索过滤 / 搜索无结果 / 点击触发 select-customer 事件 / 默认排序 / 切换增长视角 / null 数据
- **ESLint 前端测试配置**：`eslint.config.js` 新增第 4 段配置（`client/src/**/*.test.js`），注入 vitest globals（describe/it/expect/vi/beforeEach/afterEach 等）避免 no-undef 报错。
- **P0 归档（任务 5.3.2）**：`openspec/changes/build-resourceinsight-p0/` 完整复制到 `openspec/archive/2026-05-16-p0-launch/`。

### Added (此前批次)
- **GPU 查询工具函数**：`server/adapters/_common.js` 暴露 `gpuCardModelOf(instanceType)` / `gpuCardCountOf(instanceType)` / `getGpuCatalog()` / `deriveGpuInstanceFamilies()`，由 catalog 启动时铺平成 O(1) 查找表，重复 instanceType 通过 console.warn 提示运营校对。
- **GPU 适配器输出 cardModel**：`server/adapters/gpu.js` 在标准化结果上附加 `card_model` 字段（由 instance_type 派生），便于后续 collector / 报表按卡型聚合。
- **GPU catalog 一致性测试**：新增 `server/adapters/gpu-catalog.test.js`（23 用例），校验 catalog 结构、关键卡型/卡数查询、`yunxiao-product-mapping.json#gpu.instanceFamily` 与 catalog 派生集合完全一致、未知 instanceType 兼容、深拷贝隔离。
- **前端 GPU 卡型查询工具**：`client/src/composables/gpuCatalog.js` 直接 import `server/config/gpu-instance-catalog.json`，暴露 `gpuCardModelOf(input)` / `gpuCardCountOf(instanceType)` / `getGpuCatalog()`，前后端共用一份权威清单避免漂移；查询同时支持完整 instanceType 与 instanceFamily 输入。

### Changed
- **`yunxiao-product-mapping.json#gpu.instanceFamily` 白名单扩充**：从 6 个机型族（GN7/GN7vw/GN10X/GN10Xp/PNV4/GT4）扩充到 55 个，覆盖用户提供的全部 GPU 卡型，云霄 OpenAPI 服务端筛能命中所有现役机型。
- **`CustomerDrawer.vue` MOCK_POOL.gpu 演示卡型**：从 7 个粗略别名（H100/A100/V100/A10/T4/L40S/H800）改为 23 个权威卡型，保持前端演示数据与新 catalog 一致。
- **资源异动卡片机型规格列显示卡型**：`RecentPurchases.vue` 红框首段从机型族（如 `GN10X` / `PNV4` / `GN7`）替换为 catalog 派生的卡型（如 `V100-32G` / `A10-24G` / `T4-16G`），更直观地呈现客户买/退的是什么卡。GPU 行优先取 catalog 卡型，未命中或 CPU 行 fallback 到原 family。

### Added (此前批次)
- **测试基础设施（任务 3.1.x）**：根目录引入 vitest + supertest + @vitest/coverage-v8；新增 `vitest.config.js`（`globals=true`，覆盖率门禁 60%）、`tests/setup.js`（隔离临时 DB + 强制 mock 模式）；`package.json` scripts 加 `test` / `test:cov` / `smoke`。
- **后端单元测试（任务 3.2.1~3.2.4 / 3.3.1 / 3.4.1）**：新增 `aggregator.test.js`（11 用例）、`anomaly.test.js`（12 用例）、`cache.test.js`（4 用例）、`_validators.test.js`（23 用例）、`collector.test.js`（5 用例，覆盖互斥锁 409）、`database.test.js`（6 用例）、`scheduler.test.js`（3 用例，验证指数退避）。本机已跑通 50 个非 DB 用例（4 个测试套 100% 通过）；DB / 集成测试需在装好 Xcode CLT（macOS）或 Node ≤20 的环境编译 better-sqlite3 后运行。
- **集成测试（任务 3.5.1）**：`tests/integration/api.test.js` 用 supertest 覆盖 14 个端点的 happy path + 主要异常场景（共 22 用例），含 `UNKNOWN_PRODUCT/INVALID_MONTH/INVALID_LIMIT/INVALID_CUSTOMER/INVALID_MONTHS` 5 种错误码。
- **冒烟脚本（任务 5.2.1）**：`scripts/smoke.sh` 调用 health/products/overview-gpu 3 条 curl 验证部署可用性，失败退出码 1。

### Changed
- **路由层入参校验（任务 1.1.1 / 1.1.2）**：新增 `server/routes/_validators.js`（`validateProduct/validateMonth/validateLimit/validateCustomer/validateMonths/validateMode` + `requireProduct` 中间件 + `ValidationError` 类 + 6 个稳定 ERROR_CODES）；14 个端点全部前置校验，错误统一交给中间件返回 `{ok:false, error, code}` 壳。
- **错误处理与日志脱敏（任务 1.2.1 / 1.2.2）**：`server/index.js` 错误中间件按 `err.status / err.code` 输出，5xx 写日志、4xx 不写；新增 `maskSecret()` 工具函数（对 authorization/cookie/api_key/token/x-token/x-appkey 等敏感字段递归脱敏，单测覆盖）。
- **采集器互斥锁（任务 1.5.2）**：`services/collector.js` 引入产品级 `inProgress` Set + `CollectBusyError`（status=409, code=COLLECT_BUSY）；并发触发同一产品采集时第二次返回 409；`/api/collect/:product` 路由捕获后 409 直出。
- **调度器指数退避（任务 1.5.1）**：`server/scheduler.js` 重构为 `createScheduler({collectAll, setTimeoutFn, ...})` 工厂，失败按 1m/3m/9m 三段重试，第 4 次失败放弃并等待下一次正常 tick；db 改为延迟 require 以便单元测试不依赖 native 模块。
- **环境变量补全（任务 1.4.1）**：`.env.example` 增加 `SCHEDULER_ENABLED` / `COLLECT_INTERVAL_MS` / `LOG_LEVEL`，`cp .env.example .env` 后开箱即用。

### Verification
- 本机 Node v25.8.0 因缺 Xcode CLT，better-sqlite3 native 模块无法编译，影响 DB/集成测试本机执行；建议改用 Node 18/20 LTS 或 `xcode-select --install` 后重跑 `npm install && npm test`。
- 已跑通的非 DB 套件结果：50/50 通过（aggregator/anomaly/cache/_validators）。
- 冒烟脚本已 `chmod +x`，使用方式：`bash scripts/smoke.sh [host:port]`。

### Changed
- **客户范围收窄（PRD v1.1）**：ResourceInsight 服务对象从「全公司客户」收窄为「智慧行业二部（教育行业）」。所有云霄业务请求强制注入 `industryDept=["智慧行业二部"]` + `salesChannelDept=["智慧行业二部"]`，由适配器层统一拼装；不覆盖其他行业线客户。
- **数据源链路明确**：本系统**直连云霄 OpenAPI**（SHA1 签名认证：`sha1(timestamp+random+token)` → Header `appkey/timestamp/random/signature`），**不复用 CRP / 内部业务平台的 cookie 鉴权链路**。CRP 与本系统是云霄的平行消费方，无代码 / 凭证 / 客户端任何复用。`industryDept` / `salesChannelDept` 字段语义参考自 CRP 平台抓包（OpenAPI spec 漏抓但运行时支持）。
- 新增决策记录 D-8（直连云霄）/ D-9（行业边界）/ D-10（行业过滤实现），见 `docs/research/yunxiao-data-source-research.md` §8。

### Added
- 通过 git submodule 引入 `dev_standards` 规范体系（`docs/dev_standards/`），22 篇规范 + 6 个模板。
- 新增 `.codebuddy/rules/coding-standards.md`：项目级 AI 编码规范（基于 dev_standards，按本项目 Node.js + Vue 3 技术栈适配）。
- 新增 `openspec/` 变更管理目录骨架。
- 新增 `CHANGELOG.md`。
- **调研**：云霄 Open API 真实数据源接入技术调研（`docs/research/yunxiao-data-source-research.md`）。完整下载并解析云霄 OpenAPI 3.0 规范（486 endpoints，存档 `.codebuddy/yunxiao-openapi.json`）；评估 `/insight/user-activity/*` 4 个端点对前端 9 个数据维度的覆盖度；确认现有 SQLite 月度快照模型与 T+1 批量落库策略可用，无需架构重构。
- **变更管理**：新增 `openspec/changes/integrate-yunxiao-data-source/`（提案 + 设计 + 任务清单），按 AI-SDD 工作流推进 P1 阶段 GPU/CPU 真实数据接入。
- 主架构文档 `docs/design/01-architecture.md` 增加 §7「真实数据源接入」章节。
- 数据库设计文档 `docs/design/03-database-design.md` 增加 §6 P1 阶段字段扩展说明（6 个 nullable 字段：app_id / uin / instance_family / region / source / raw_payload）。
- `.env.example` 增加 `YUNXIAO_INDUSTRY_DEPT` / `YUNXIAO_SALES_CHANNEL_DEPT` 配置项。
- `_common.js` 增加 `yunxiaoIndustryFilter(env, product)` 工具函数：统一解析行业过滤参数，支持 .env 覆盖 + JSON 配置兜底。
- 调研报告 §4.3 增加「接口对账表」（证明 4 个接口 100% 覆盖前端 9 个数据维度，无需申请其他端点）+「可直接抄送的权限申请单 Markdown」。
- **前端新视图（静态 mock）**：新增 `client/src/components/RecentPurchases.vue`「资源新增动态」面板，挂在 `App.vue` 现有视图最下方。包含：1d/7d/30d 时间窗切换、4 卡 KPI（采购单/新增实例/新增核心/破冰客户）、每日采购体量柱状图、破冰新客户卡片列表、新开实例流水表格（机型族 tag + 状态过滤）。数据为 mock，待权限批复后切换为云霄 `POST /beacon/flow/buy-flow/list`。
- **`RecentPurchases.vue` 视图增强**：① 时间窗新增业务标签「今日/本周/本月」，与原「过去 1/7/30 天」滚动窗并列展示，默认选中「本周」，业务窗使用 18% 加粗字重区分；② 破冰客户卡片新增 `productType` 角标（GPU 暖橙 / CPU 蓝 / GPU+CPU 紫），mock 数据中 4 家智算/教育客户区分了 GPU 与 CPU 首单类型；③ 流水表格列头支持点击排序，可排序列：提单时间/客户/地域/机型族/数量/核数/状态（状态按 doing>done>closed 业务优先级），默认按时间倒序，列头显示 ⇅/▲/▼ 三态指示符，sorted 列高亮主题色。
- **删除 `AnomalyPanel.vue` 异常波动客户面板（3σ 判定）**：用户决策——该面板与「资源异动」事件流信息重叠，且月聚合的统计异常对当前业务诉求（看新开 / 退量明细）价值有限，整块下线。`App.vue` 同步移除 `loadAnomaly()`、`anomaly` ref、`AnomalyPanel` 引用与 `grid-2` 布局；`onChangeMonth` 不再触发 anomaly 接口。
- **新增 `AiInsight.vue` 资源洞察分析概要面板**：放置于「资源异动」表格下方，承载 LLM 自动生成的文字洞察。结构：① 顶部一句话总结（含色调 positive/negative/neutral，左侧色条强调）；② 4 类发现分组卡片（突然新开 / 持续掉量 / 一开一退规格切换 / 可用区集中度）每张卡片含若干客户级 / 维度级要点，客户名可点击联动 CustomerDrawer；③ 行动建议清单（编号气泡）。当前为 mock 静态示例，按 `props.product` 切换 GPU / CPU 两套总结文案；接入云霄后将改为后端 `/api/insight/summary?product=&window=` 由 LLM 基于 buy-flow + return + 月度趋势数据自动产出。
- **`AiInsight.vue` 信息架构调整（v2）**：① 标题由「资源洞察分析概要 / Resource Insight Summary」精简为「资源洞察分析 / Resource Insight」；② 移除底部独立的「建议跟进」编号气泡块（与上方洞察脱节），改为把每条建议**内嵌**到对应洞察条目下方——每个 item 新增 `action` 字段，渲染为虚线分隔的「应对策略」徽章 + 文字行，徽章颜色跟随分组色调（positive=绿 / negative=红 / neutral=紫 / info=蓝）。客户级建议直接挂在客户行下方，区域 / 机型类维度建议挂在维度行下方，做到「现象—对策」就近匹配。后端返回 JSON schema 同步更新为 `groups[].items[].action: string`。
- **`RecentPurchases.vue` 重构为「资源异动」单表面板**：删除 KPI 4 卡 / 每日采购体量柱状图 / 破冰客户卡片三个子区块，整块收敛成一个**事件流表格**，同时承载「新开（open）」与「退回（return）」两类事件，对应未来云霄 `/beacon/flow/buy-flow/list` + `/beacon/flow/return/list` 双数据源。表格 6 列：事件 / 客户 / 可用区 / 类型(GPU/CPU) / 机型规格 / 台数·卡(核)数。事件类型用绿(open)/红(return) 双色 tag + 行首色条提示；数量列上行显「+48 卡」/「−16 卡」（GPU）或「+256 核」/「−128 核」（CPU），下行显「+6 台」/「−2 台」，带正负号和颜色。新增 `事件 [全部/新开/退回]` 过滤 chip；工具条右侧实时统计「新开 X 条 · 退回 Y 条 · 净增 ±N 台」。表格列头继续支持点击排序（事件按 open>return 优先级）。
- **「资源异动」跟随顶部产品切换（v2 调整）**：移除组件内的「产品 全部/GPU/CPU」过滤 chip 与表格中的「类型」列——既然顶部 `AppHeader` 已经是 GPU/CPU/COS/CBS/... 的产品维度切换，子模块再设产品过滤是冗余。现表格列收敛为 5 列（事件 / 客户 / 可用区 / 机型规格 / 台数·卡(核)数），mock 数据按 `props.product` 自动过滤为对应 productKind，单位列在「卡」与「核」间自动切换。

### Identified Blockers
- **云霄业务接口权限**：当前 `EDU_TWO_RES_KEY` token 仅有探针级权限（`/healthz` + `/v3/api-docs`），所有业务数据接口返回 401；P1 开发启动前必须先申请 `/insight/user-activity/*` 调用权限。**申请说辞已收窄**：数据范围限定 `industryDept=智慧行业二部`，最小权限原则。
- **GPU/CPU 维度白名单**：需从云霄运营方获取准确的 `instanceCategory + instanceFamily + deviceClass` 分类清单，写入 `server/config/yunxiao-product-mapping.json`。

## [0.1.0] - 2026-05-11

### Added
- 初始版本：资源消耗洞察分析系统（ResourceInsight）。
- 后端：Express + better-sqlite3，7 个云产品适配器（GPU/CPU/COS/CBS/TRTC/Tokens/BigData），TOP-N 聚合 + 3σ 异常检测 + 月度同环比。
- 前端：Vue 3 + Vite，9 个组件（产品 Tabs / 概览卡片 / 趋势 / TOP10 环形 / 月度变化 / 异常面板 / 多月对比表 / 客户下钻抽屉）。
- 文档：`docs/requirements/`（3 篇）+ `docs/design/`（3 篇）+ `docs/delivery/`（3 篇）。
