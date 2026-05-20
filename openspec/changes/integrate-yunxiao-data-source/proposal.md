# 提案：接入云霄 Open API 作为 GPU / CPU 真实数据源

> **状态**：📝 草稿
> **提案人**：huangnavy
> **提交日期**：2026-05-14
> **优先级**：P1（PRD 里程碑 P1 收尾必交）
> **关联文档**：
> - 调研报告：`docs/research/yunxiao-data-source-research.md`
> - 产品 PRD：`docs/requirements/01-prd.md` §6 里程碑 P1
> - 当前架构：`docs/design/01-architecture.md`
> - 数据库现状：`docs/design/03-database-design.md`

---

## 一、背景

ResourceInsight P0 阶段已完成前后端骨架与全链路 mock 数据贯通（v0.1.0），7 款云产品适配器都走 `generateMockConsumption` 兜底分支。要进入 P1 阶段，**首要任务是把 GPU / CPU 两款产品的数据源换成真实云霄 Open API**。

但启动开发前需要回答 4 个问题，已经在 `docs/research/yunxiao-data-source-research.md` 完成详细调研：

1. **云霄 API 能否覆盖前端 9 个数据维度？** ✅ 能（`/insight/user-activity/*` 4 件套）
2. **当前持有的 token 是否能直接调用？** ❌ 不能，所有业务接口返回 401
3. **现有存储方案是否够用？** ✅ 够用，少量字段扩展即可
4. **采集策略选实时还是 T+1 批量？** T+1 批量

## 二、目标

- **G1**：GPU 适配器从 mock 切到云霄真实数据源；
- **G2**：CPU 适配器同上；
- **G3**：保持适配器统一契约不变（`fetchConsumption({month, env, mock})`），mock 模式可一键回滚；
- **G4**：现有月度快照表能存下"appId / 机型族 / 地域 / 数据来源 / 原始 payload"5 个新维度；
- **G5**：每日 02:00 自动采集；月初额外补跑上月汇总；
- **G6**：与运营线下账单数据交叉核对，**指标偏差 ≤ 5%**；
- **G7**：所有云霄请求**强制注入** `industryDept=["智慧行业二部"]` + `salesChannelDept=["智慧行业二部"]`，**数据范围限定教育行业**，由适配器层统一拼装、配置化可调整。

## 三、非目标

- ❌ 不接入 COS / CBS / TRTC / Tokens / BigData（P2 阶段）
- ❌ 不切换数据库（SQLite 容量充足）
- ❌ 不引入 Redis / 消息队列（5min Map 缓存够用）
- ❌ 不改前端任何代码（适配器层换实现，对前端透明）
- ❌ **不复用 CRP / 内部业务平台的 cookie 鉴权链路**：本系统直连云霄 OpenAPI（SHA1 签名认证：`sha1(timestamp+random+token)` → Header `appkey/timestamp/random/signature`），不引入 IOA / Passport / woa-cookie-grabber 任何组件。CRP 数据底层与本系统同源（云霄），但二者是**平行消费方**，无代码 / 凭证 / 客户端任何复用。
- ❌ **不覆盖智慧行业二部以外的客户**：本系统仅服务教育行业线，其他事业群 / 行业线数据不在范围内。

## 四、影响范围

| 模块 | 改动范围 | 风险 |
|---|---|---|
| `server/adapters/gpu.js` | 重写 fetchConsumption 真实分支 | 中 |
| `server/adapters/cpu.js` | 重写 fetchConsumption 真实分支 | 中 |
| `server/adapters/_common.js` | 增加 `yunxiaoHeaders / mapInsightItem` 工具 | 低 |
| `server/config/yunxiao-product-mapping.json`（**新增**） | GPU/CPU 维度白名单（instanceFamily/deviceClass） | 低 |
| `server/database.js` | 加 6 个 nullable 字段 + 2 个索引 | 低 |
| `docs/design/01-architecture.md` | 增加 §7 真实数据源接入章节 | 无 |
| `docs/design/03-database-design.md` | 同步表结构 | 无 |
| `.env.example` | 增加 `YUNXIAO_API_BASE_URL / YUNXIAO_APPKEY / YUNXIAO_TOKEN / USE_MOCK` | 无 |
| 前端 | **零改动** | — |

## 五、关键风险

| 风险 | 概率 | 影响 | 缓解 |
|---|:---:|:---:|---|
| **R1 · 云霄 token 权限申请走流程慢** | 高 | 中 | 调研期间继续走 mock；申请走通后 1 天可切真实 |
| **R2 · GPU/CPU 维度白名单不准** | 中 | 高 | 找云霄运营拿准确清单；写到独立 JSON 配置可热修 |
| **R3 · 响应字段名与推断不符** | 中 | 中 | 首次接入保留 `raw_payload` 原始 JSON；适配代码只依赖必要字段 |
| **R4 · 接口限流被拒** | 低 | 中 | 并发 ≤ 3 + 指数退避；月度补跑分散到 03:00–05:00 |
| **R5 · 客户名映射不到位** | 中 | 低 | 先用 `appId` 占位入库，映射服务上线后离线补刷 |

## 六、前置条件（Blocker）

**所有开发任务在以下 2 项完成前都阻塞**：

1. **🔒 P-1 · 云霄业务接口权限**：申请 `EDU_TWO_RES_KEY` 或新 token 拿到 `/insight/user-activity/*` 调用权限，**数据范围限定 `industryDept = "智慧行业二部"`**（最小权限原则，预计批复更快）
2. **🔒 P-2 · GPU/CPU 维度白名单**：从云霄运营方获取准确的 `instanceCategory + instanceFamily + deviceClass` 分类清单

> P-1、P-2 走完之后开发预计 ≤ 3 天可上线 GPU/CPU 真实接入。

## 七、成功度量

| 指标 | 目标 |
|---|---|
| GPU 月度总量与运营线下数据偏差 | ≤ 5% |
| CPU 月度总量与运营线下数据偏差 | ≤ 5% |
| 单产品采集 P95 耗时 | ≤ 30 s |
| 采集任务成功率（连续 7 天） | ≥ 99% |
| 切回 mock 的回滚时间 | ≤ 1 min（改 .env `USE_MOCK=true` 重启） |
| 影响前端用户的数据空白 | 0 次 |

## 八、决策清单

详见调研报告 §8。本提案的关键决策：

- **D-1**：T+1 批量落库，不实时直连
- **D-2**：核心 API = `/insight/user-activity/top-active` + `top-increase` + `top-decrease`
- **D-3**：GPU/CPU 拆分用 `instanceCategory + instanceFamily` 白名单
- **D-4**：唯一键用 `appId`，customer 名用作展示
- **D-5**：扩展现有 `consumption_monthly` 而非新建 raw 表
- **D-8**：**直连云霄 OpenAPI**（SHA1 签名认证），**不经 CRP**
- **D-9**：**客户范围 = 智慧行业二部（教育行业）**，请求体强制注入 `industryDept` + `salesChannelDept`

## 九、下一步

进入 AI-SDD Phase 2 规格 / Phase 3 设计：

- [x] 调研（本提案 + 研究报告）
- [ ] **设计**（`design.md` 适配器细节 / 重试 / 限流 / 配置）
- [ ] **任务拆解**（`tasks.md`）
- [ ] 等 P-1 + P-2 解锁 → 实现
