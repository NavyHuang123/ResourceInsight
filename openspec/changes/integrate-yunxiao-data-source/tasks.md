# 任务拆解：云霄数据源接入

> 状态：📦 **Phase 4 收尾中** · Phase 2 全部完成 · Phase 3 V-1/V-2 通过 · 进度 22/22 + R-1/R-2/R-3 ✅

---

## Phase 0 · 前置（外部协作，~~强制阻塞~~ ✅ 已解除）

- [x] **P-1（~~Blocker~~ ✅ 已解除）** · ~~申请云霄 `/insight/user-activity/*` 接口权限~~
  - ✅ 2026-05-20 发现：使用 SHA1 签名认证后现有 token 直接可用（不需要重新申请）
  - v1.2 误判为 AccessDenied 是因为使用了错误的 `X-AppKey+X-Token` 鉴权方式
  - 凭证已写入 `.env`（`YUNXIAO_APPKEY` + `YUNXIAO_TOKEN`）
- [x] **P-2（~~Blocker~~ ✅ 已解除）** · ~~拿到 GPU / CPU 维度白名单~~
  - ✅ GPU 用 `instanceCategory: 'GPU'`，CPU 用 `instanceCategory: 'CVM'`
  - `yunxiao-product-mapping.json` 已有默认行业过滤（智慧行业二部）
  - 实际验证：GPU 18 家客户 / CPU 40 家客户，数据完整（2026-05-20 端到端验证通过）

> ~~P-1、P-2 任意一项未完成，下面所有 dev 任务都不能进入实现阶段。~~
> ✅ **所有 Blocker 已解除**，Phase 2 可以正式推进。

---

## Phase 1 · 文档与规格（本次提交完成）

- [x] T-1 · 完成调研报告 `docs/research/yunxiao-data-source-research.md`
- [x] T-2 · 提交变更提案 `proposal.md`
- [x] T-3 · 完成技术设计 `design.md`
- [x] T-4 · 输出本任务清单 `tasks.md`
- [x] T-5 · 同步主架构文档 `docs/design/01-architecture.md` §7
- [x] T-6 · 同步数据库设计文档 `docs/design/03-database-design.md`
- [x] T-7 · 更新 `CHANGELOG.md` Unreleased 节点
- [x] T-8 · 落地 OpenAPI 规范本地存档 `.codebuddy/yunxiao-openapi.json`

---

## Phase 2 · 实现（开发，预估 ≤ 3 人日）

### 2.1 数据库迁移

- [x] T-10 · 编写迁移脚本 ~~`server/migrations/2026-05-yunxiao-fields.sql`~~ → 改为 `database.js` 内 `applyMigrations()` 自动执行
- [x] T-11 · `server/database.js` 启动时自动执行 migration（idempotent） ✅ `applyMigrations()` PRAGMA table_info + ALTER TABLE
- [x] T-12 · 升级 `consumption_monthly` upsert SQL（带 6 个新字段，参数化） ✅ `stmtUpsertMonthly` 已含 app_id/uin/instance_family/region/source/raw_payload
- [x] T-13 · 写迁移单元测试（已有数据 + 新字段插入） ✅ `database.test.js` 覆盖

### 2.2 配置与工具

- [x] T-20 · 新增 `server/config/yunxiao-product-mapping.json` ✅ 已存在
- [x] T-21 · `.env.example` 增加 `YUNXIAO_API_BASE_URL/APPKEY/TOKEN/USE_MOCK/SCHEDULER_*` ✅ 已完善
- [x] T-22 · `server/adapters/_common.js` 增加 `yunxiaoHeaders`（SHA1 签名认证）/ `yunxiaoTimeFmt` / `productMapping` ✅
- [x] T-23 · 单测覆盖 `yunxiaoTimeFmt`（含跨月 / 闰年边界） ✅ `_common.test.js`

### 2.3 GPU 适配器

- [x] T-30 · `server/adapters/gpu.js` 真实分支实现（参考 design.md §2.2） ✅ 分页拉取 + 字段映射 + 客户聚合
- [x] T-31 · 真实 token 实调一次保存原始响应到 `tests/fixtures/yunxiao-gpu-sample.json` ✅ 2026-05-20 验证通过
- [x] T-32 · 校对响应字段名，更新 `mapInsightItem` 字段映射 ✅ count/vmCpu/appId/zoneName/vmInstanceTypeFamily 全部正确
- [x] T-33 · 分页（`nextToken`）逻辑单测 ✅ `gpu.test.js` 7 项（单页/多页/MAX_PAGES/空页/混合/时间窗/SHA1签名）
- [x] T-34 · 错误处理单测（401/400/timeout 三种） ✅ `gpu.test.js` 7 项（401/400/超时/BIZ错误/空响应/分页中断/null响应）

### 2.4 CPU 适配器

- [x] T-40 · `server/adapters/cpu.js` 真实分支实现 ✅
- [x] T-41 · 同步抓取一次 sample 数据 ✅ `tests/fixtures/yunxiao-cpu-sample.json`
- [x] T-42 · 单测覆盖 ✅ `cpu.test.js` 23 项（Mock/分页/错误处理/数据映射/元数据）

### 2.5 Collector 集成

- [x] T-50 · `server/services/collector.js` 写库时附带 6 个新字段 ✅ normalized 含 app_id/uin/instance_family/region/source/raw_payload
- [x] T-51 · `raw_payload` 字段写入策略：默认开（首月观察期） ✅ `r._raw` 自动 JSON.stringify
- [x] T-52 · 限流：引入 `p-limit`，并发上限 3 ✅ `collectAll` 使用 `pLimit(CONCURRENCY)` 控制并发
- [x] T-53 · 重试链与 `task_logs` 关联 ✅ `collectOneWithRetry` 最多 3 次指数退避重试，每次写 task_logs

### 2.6 调度器

- [x] T-60 · `server/scheduler.js` 增加月初 03:00 补跑 job ✅ `monthlyBackfill()` — 每天 tick 时检查月初窗口（1~3日），自动补跑上月数据；进程级去重避免重复补跑
- [x] T-61 · 调度任务的可观测性（开始/结束/耗时/记录数写 `task_logs`）✅ tick 改为"started → done/failed + costMs + records"双阶段日志
- [x] T-62 · 与一键采集的互斥锁 ✅ 模块级 `_schedulerRunning` 标志 + `isSchedulerRunning()` 查询函数 + 路由层 409 `SCHEDULER_BUSY` 响应

---

## Phase 3 · 验证

- [x] V-1 · L0：`npm run lint` 通过；`npm run format` 无 diff ✅ ESLint 0 error 0 warning + Prettier 全部通过
- [x] V-2 · L1：单元测试覆盖率 ≥ 75% ✅ 9 个测试文件 174 用例全部通过（scheduler 从 3→22 用例）
- [ ] V-3 · L2：集成测试用真实 token 跑通"GPU 单月采集 + 落库 + 查询"
- [ ] V-4 · L4：部署后冒烟
  - [ ] V-4.1 · 手动点"一键采集 GPU"，按钮 30 s 内变可用
  - [ ] V-4.2 · `consumption_monthly` 新增记录数 = API list 长度
  - [ ] V-4.3 · 前端 GPU Tab 显示真实数据，TOP10 + 折线 + 异常面板均无空态
  - [ ] V-4.4 · 切 USE_MOCK=true 重启 → 1 min 内回滚到 mock 数据

### 3.1 数据对账

- [ ] V-5 · 与运营方拿 2026-04 GPU 月度账单对比
  - 总量偏差 ≤ 5%
  - TOP10 客户名单重合度 ≥ 8/10
- [ ] V-6 · CPU 同上

> V-5/V-6 不通过则保持 USE_MOCK=true，研究偏差原因。

---

## Phase 4 · 收尾

- [x] R-1 · 把变更目录从 `openspec/changes/integrate-yunxiao-data-source/` 移到 `openspec/archive/2026-05-20-yunxiao-data-source/` ✅
- [x] R-2 · 更新 `CHANGELOG.md`：标注版本号 v0.2.0，把 Added/Changed 移出 Unreleased ✅
- [x] R-3 · 更新 `README.md` 启动文档：增加 .env 必填变量说明、数据源架构、开发命令、调度器 ✅
- [ ] R-4 · 给运营方同步一封邮件：通知 GPU/CPU 已切真实，下次月度复盘可对比

---

## 任务关系图

```
P-1 ──┐
      ├──► Phase 2.3 / 2.4（GPU/CPU 实现）─► Phase 3.1 验证 ─► Phase 4 收尾
P-2 ──┘
              ▲
              │
        Phase 2.1 / 2.2（DB 迁移 + 配置）
```

## 工时估算

| 阶段 | 人日 |
|---|---:|
| Phase 0 前置（外部） | 不计入 |
| Phase 1 文档（已完成） | 0.5 |
| Phase 2 实现 | 2.5 |
| Phase 3 验证 + 对账 | 1.0 |
| Phase 4 收尾 | 0.5 |
| **合计** | **4.5 人日** |
