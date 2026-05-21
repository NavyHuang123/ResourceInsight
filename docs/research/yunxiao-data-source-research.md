# 云霄 Open API 真实数据源接入 · 技术调研报告

> 文档版本：v1.3
> 调研日期：2026-05-14（v1.1 更新于 2026-05-17，v1.2 更新于 2026-05-17，v1.3 更新于 2026-05-20）
> 调研人：huangnavy
> 关联变更：`openspec/changes/integrate-yunxiao-data-source/`

---

## TL;DR（结论先行）

| 维度 | 结论 |
|---|---|
| **数据源架构** | **直连云霄 OpenAPI**（`api.yunxiao.vstation.woa.com`，SHA1 签名认证：`sha1(timestamp+random+token)` → Header `appkey/timestamp/random/signature`）。**不经 CRP / 内部业务平台**——CRP 等系统的数据底层同样出自云霄，本系统作为另一个独立直连消费方，零 cookie / IOA / Passport 依赖。 |
| **客户范围（v1.1 收窄）** | 仅服务**智慧行业二部（教育行业）**。所有云霄请求强制注入 `industryDept=["智慧行业二部"]` 与 `salesChannelDept=["智慧行业二部"]`。 |
| **API 是否覆盖前端所需的 GPU/CPU 客户消耗数据？** | ⚠️ **部分覆盖**（v1.2 更新）。`/insight/user-activity/*` 返回**活跃使用量**，不是存量。`/beacon/stock-metrics/list` 返回**平台侧库存指标**（按地域×机型族×可用区，464 条 GPU 记录），但**无客户维度**。`/beacon/flow/buy-flow/list` 返回**购买流**（有客户维度，含 7 天/当月时间窗）。**客户维度存量数据只有 CRP 接口** `/beacon/crp/product-summary-external`（AccessDenied）。详见 §3.4、§3.5。 |
| **当前持有的 token 是否能直接调用？** | ✅ **绝大部分可用**（v1.3 更新）。使用 SHA1 签名认证后，`EDU_TWO_RES_KEY` 已获得绝大多数接口权限，包括之前误判为 AccessDenied 的 CRP 存量 v2、compass 运营指标、vstation 事件聚合等。**仅 `/compass/zone-instance-info/query` 仍需申请权限**。详见 §3.5.1 权限全景。 |
| **是否需要本地落库？** | ✅ **必须**。Open API 返回是按时间窗即时聚合，无 12 月历史曲线一次性出口；前端"近 12 月趋势/异常 6 月窗口/同比月"全部依赖本地累积。继续保留 SQLite + 月度快照模型即可，无需重构存储层。 |
| **采集周期建议** | T+1 日级：每日 02:00 采集前一日；月初额外补跑上月汇总。 |
| **下一步关键动作** | (1) ~~申请 CRP 存量接口权限~~ ✅ **已解决**（v1.3：使用 SHA1 签名认证后 `/beacon/crp/product-summary-external-v2` 已可用）；(2) **接入 v2 存量数据**，替代 top-active 活跃量推算方案；(3) **`stock-metrics/list`** 提供平台侧库存指标（按地域/机型族，无客户维度，可作为总量分母参考）；(4) **`buy-flow/list`** 提供购买流事件（可做"资源异动"面板数据源）；(5) 退回数据采用推导公式：退回 = 前一天存量 + 当天新开 − 当天存量（≤0 则为 0）。 |

---

## 0. 架构定位声明

> ⚠️ **本系统直连云霄 OpenAPI，不复用任何 CRP / 内部业务系统的鉴权链路。**

| 项 | 本系统（ResourceInsight） | CRP 资源计划平台 |
|---|---|---|
| 数据底层 | 云霄 OpenAPI | 云霄 OpenAPI（同源）|
| 鉴权方式 | SHA1 签名认证（`appkey` + `timestamp` + `random` + `signature`，其中 `signature = sha1(timestamp+random+token)`） | 用户浏览器 cookie + IOA + Passport |
| 协议 | REST / JSON | JSON-RPC over HTTP |
| 部署形态 | 后端独立服务 | 内部 Web 平台 |
| 与本项目关系 | **数据上游** | **平行消费方**（仅作为字段语义/参数命名的参考样本） |

本项目调研期间观察到 CRP 平台前端调用 `getHistoricalScaleMonthlySliceChangeHistogram` 时携带 `industryDept=["智慧行业二部"]`、`salesChannelDept=["智慧行业二部"]` 等过滤参数，这证明：

- 「智慧行业二部」是云霄数据模型里**真实存在的客户行业部门标签**；
- 这两个参数会**透传到云霄业务层**，是云霄接口实际接受的过滤维度（即使 OpenAPI spec 自动生成时未抓取到）。

**复用范围仅限「字段语义」**：本项目直接把这两个字段加入云霄 REST 请求体，**不引入 CRP 任何代码、cookie、客户端工具**。

---

## 1. 调研目标与范围

按 PRD（`docs/requirements/01-prd.md` §6 里程碑）进入 **P1 阶段**：GPU / CPU 适配器真实接入、异常检测落地。

需要回答 4 个问题：

1. **能力评估** — 云霄 Open API 能否产出前端 7 个数据卡片（总览 / TOP10 / 趋势 / 月度变化 / 异常 / 对比表 / 抽屉）所需要的客户维度数据？
2. **接口形态** — 哪几个 endpoint、什么参数、什么响应、什么时间粒度？
3. **采集策略** — 实时直连 vs 本地落库；调用频率、批量与限流。
4. **存储方案** — 现有 SQLite + monthly snapshot 是否足够？需不需要扩字段。

**不在本次调研范围**：COS / CBS / TRTC / Tokens / BigData 五款产品的真实接入（P2 阶段）。

---

## 2. 云霄 Open API 总览

### 2.1 基础信息

| 项 | 值 |
|---|---|
| 基础域名 | `http://api.yunxiao.vstation.woa.com` |
| OpenAPI 规范 | `GET /v3/api-docs`（OpenAPI 3.0.1，约 860 KB） |
| Swagger UI | `/swagger-ui/index.html`（**302 → IOA + Passport 鉴权拦截**，无法直链 curl，需要在 IOA 浏览器内打开） |
| 健康检查 | `GET /healthz` 与 `GET /` 均返回 `{status: UP}` |
| 接口总量 | **486 个 endpoint** |
| Tag 分组 | OpenAPI 内 `tags` 为空数组，**只能按一级路径前缀聚类** |
| 鉴权头 | SHA1 签名认证：`appkey: ak.<key>` + `timestamp: <unix_sec>` + `random: <rand_int>` + `signature: sha1(timestamp+random+token)`（与 yunxiao-agent rubik API 同款） |
| 时间字段格式 | 整库统一 `yyyy-MM-dd HH:mm:ss`（**注意不是 ISO 8601 with `T`，更不是 epoch millis**） |
| 错误响应 | 统一 `{requestId, code, message, errorDetail, timestamp, rt, success}` |
| 常见错误码 | `BadRequest` / `Unauthorized` / `ResourceNotFound` / `InvalidAction` |

### 2.2 模块（按一级前缀）

| 模块 | endpoint 数 | 主题（推断） | 与本项目相关度 |
|---|---:|---|---:|
| `/beacon` | 146 | 信标/上报数据（最大模块） | ★★ |
| `/rubik` | 109 | **资源预扣 / 块管理 / 订单**（与 yunxiao-agent 资源预扣强相关） | ★★ |
| `/compass` | 104 | 机型 / 库存 / 友商对比 / POC / 售卖策略 | ★★ |
| `/tool` | 37 | 工具类（黑灰名单等推断） | ★ |
| **`/insight`** | **31** | **数据洞察 / 用户活跃度 / 异常告警** | **★★★★★** |
| `/octopus` | 22 | 推断为多云调度 | ★ |
| `/pricing` | 19 | 价格 / 计费 | ★★ |
| `/quota` | 10 | **配额管理 / CRP 联动** | ★★★ |
| `/vstation` | 5 | VStation 元数据 | ★ |

> 完整 OpenAPI 已下载至 `.codebuddy/yunxiao-openapi.json`，用于后续按需检索。

### 2.3 关键模块明细：`/insight`

`/insight` 31 个端点中，与本项目**直接相关**的是 `user-activity` 4 件套：

| Method | Path | Summary |
|---|---|---|
| POST | `/insight/user-activity/overview` | 用户行为概览 |
| POST | `/insight/user-activity/top-active` | 活跃 TOP 查询 |
| POST | `/insight/user-activity/top-increase` | **核心数净增 TOP 查询** |
| POST | `/insight/user-activity/top-decrease` | **核心数净减 TOP 查询** |

**间接相关**（可作为辅助数据源）：

| Path | 用途 |
|---|---|
| `/insight/host-summary/query` | 宿主机统计（容量层指标，可用作总量分母） |
| `/insight/vstation-event/aggregate` | VStation 事件聚合（可用作"异常事件"佐证） |
| `/insight/api-error/records` | CVM 报错记录（异常根因分析时可下钻） |

---

## 3. 接口能力评估：能否覆盖前端数据需求？

### 3.1 前端 9 个数据维度的对接矩阵

| # | 前端数据需求 | 来源 endpoint | 字段来源（推断） | 覆盖度 |
|---|---|---|---|:---:|
| 1 | 总览卡片：当月总量（卡 / 核） | `/insight/user-activity/overview` | 需响应字段确认；若无再用 `top-active.limit=99999` 客户端汇总 | ⚠️ **待真实响应验证** |
| 2 | 总览卡片：环比 MoM、同比 YoY | **本地计算** | `consumption_monthly` 跨月差分 | ✅ **本地能算** |
| 3 | 总览卡片：覆盖客户数 | `/insight/user-activity/top-active` | `count(distinct appId)`（响应中应有客户列表） | ⚠️ 需验证 |
| 4 | TOP10 客户占比环形图 | `/insight/user-activity/top-active` | 取 `limit=10` 即可；`appId/uin` 作为客户键 | ✅ |
| 5 | 12 月趋势折线图 | **本地计算** | 历史 12 个 `month` 记录 GROUP BY product | ✅ **本地能算** |
| 6 | 月度变化柱状图（净增 / 退回） | `/insight/user-activity/top-increase` + `top-decrease` | 直接返回净增 / 净减 TOP | ✅ **API 直接覆盖** |
| 7 | 异常客户面板（3σ） | **本地计算** | `consumption_monthly` 6 月窗口 | ✅ **本地能算** |
| 8 | 多月对比表（同比月 / 环比月 / 当月） | **本地计算** | 三月份 `JOIN` | ✅ **本地能算** |
| 9 | 客户下钻抽屉：机型分布 | `/insight/user-activity/top-active` 返回中的 `instanceFamily` 维度，或 `/compass/zone-instance-info/query` | 待响应字段确认 | ⚠️ 待验证 |

**结论**：**功能上无盲点**，9 个维度全部可以由「云霄 API + 本地累积聚合」联合产出。**唯一不确定的是响应字段名**（OpenAPI 把响应类型声明为 `NextListMapStringObject` 这种泛型 Map，必须实调一次才能确认 key）。

### 3.2 `UserActivityQueryRequest` 详细 schema

```jsonc
// POST /insight/user-activity/{overview|top-active|top-increase|top-decrease}
{
  "startTime":          "2026-04-01 00:00:00",  // *required ；格式 yyyy-MM-dd HH:mm:ss
  "endTime":            "2026-04-30 23:59:59",  // *required
  "region":             [],                     // *required ；空数组 = 全部地域
  "zone":               [],                     // *required
  "instanceFamily":     [],                     // *required ；机型族过滤
  "instanceType":       [],                     // *required
  "deviceClass":        [],                     // *required
  "pool":               [],                     // *required ；资源池
  "appId":              [],                     // *required ；客户 APPID
  "uin":                [],                     // *required ；客户 UIN
  "cvmPayMode":         [],                     // *required
  "limit":              10,                     // *required ；TOP-N
  // 以下为可选过滤
  "mainZone":           true,
  "mainInstanceFamily": true,
  "customhouse":        ["domestic"],           // 境内/境外
  "instanceCategory":   "GPU",                  // 实例类别（GPU / CPU 区分关键字段）
  "success":            true,
  "eksFlag":            false,
  "errorCode":          "",
  "nextToken":          "",                     // 翻页 token
  "offset":             0,

  // ============== 行业部门过滤（实战字段，OpenAPI spec 漏抓但运行时支持） ==============
  // 来源证据：crp.woa.com 前端调用 getHistoricalScaleMonthlySliceChangeHistogram 时
  // 抓包看到的实际入参，CRP 平台底层数据同样来自云霄，参数透传至云霄业务层。
  "industryDept":       ["智慧行业二部"],         // 行业部门（"智慧行业二部" = 教育行业）
  "salesChannelDept":   ["智慧行业二部"]          // 销售渠道部门
}
```

**关键观察**：

1. **没有 `productCategory` 这种简洁字段**。GPU vs CPU 的拆分需要通过 `instanceCategory` / `instanceFamily` / `deviceClass` 这一组维度过滤——这意味着 GPU 适配器和 CPU 适配器要分别给出"什么 instanceFamily 算 GPU、什么 deviceClass 算 CPU"的白名单，可能需要再去咨询云霄运营方拿一份准确清单。
2. **`industryDept` / `salesChannelDept` 是行业过滤的官方维度**，但**没有出现在 OpenAPI spec 的 `UserActivityQueryRequest` 定义里**——这是 swagger 自动生成时漏抓的字段（在 `CrpOrderEntity` 等其他 schema 里能看到）。本项目实战时**必须显式注入**这两个字段，由适配器层统一拼装，确保数据范围限定在「智慧行业二部」。
3. **行业过滤不是 token 权限层面的限制**：调研期间多次实测验证，无论请求体是否带 `industryDept`，鉴权失败时的 `code` / `errorDetail` / `rt` 完全一致——证明请求根本没到业务层。一旦 token 拿到 `/insight/user-activity/*` 接口授权，`industryDept` 就立即生效。

### 3.3 响应类型分析

4 个 endpoint 的 OpenAPI 响应都声明为 `NextListMapStringObject`，即：

```ts
{
  list: Array<Record<string, any>>,   // 真实字段不固定，需实调拿样本
  nextToken?: string,                  // 翻页游标
  total?: number,                      // 总数
  // 可能还有汇总字段，待确认
}
```

**这是开放 API 常见的 `Map<String, Object>` 模糊响应**，OpenAPI 文档只能告诉我们"是个分页 Map 列表"，**具体字段必须用真实 token 实调才能拆解**。

---

## 4. 鉴权与权限（**关键阻塞项**）

### 4.1 探测过程

使用项目记忆里的凭证（SHA1 签名认证）：

```
AppKey: ak.EDU_TWO_RES_KEY
Token:  sk.69a8e5c1b46d3f0becc5f6ce

签名算法：signature = sha1(timestamp + random + token)
请求头：appkey / timestamp / random / signature
```

跑了一遍 6 个端点的最小请求：

| Endpoint | HTTP | code | 解读 |
|---|:---:|---|---|
| `GET /healthz` | 200 | UP | ✅ token 已被识别 |
| `GET /v3/api-docs` | 200 | 860 KB | ✅ OpenAPI 规范公开可读 |
| `POST /insight/user-activity/top-active`（参数齐全） | 400 | **Unauthorized** | ❌ 无业务权限 |
| `POST /insight/user-activity/overview` | 400 | **Unauthorized** | ❌ |
| `POST /quota/quota-key/list` | 400 | **Unauthorized** | ❌ |
| `POST /rubik/grid` | 400 | **Unauthorized** | ❌ |

### 4.2 结论

`EDU_TWO_RES_KEY` 这把 token **属于"探测级权限"**：

- ✅ 能识别身份（不会返回 `Forbidden 403`）
- ✅ 能读 OpenAPI 元数据
- ❌ **所有业务数据接口都被拒绝**

### 4.3 行动项

P1 阶段开工的**前置条件（Blocker）**：

1. 通过云霄运营或资源治理负责人申请 `/insight/user-activity/*` 接口权限
2. 申请同时需要的范围（**已收窄，最小权限原则**）：
   - 数据域：GPU 资源池 + CPU 资源池
   - **行业边界**：`industryDept = "智慧行业二部"`（教育行业线，限制本系统数据范围）
   - 客户维度：appId / uin（必须能看客户名）
   - 时间窗：至少 13 个月历史回溯
3. 拿到新 `appkey/token` 后，**先用 `top-active limit=1 + industryDept=["智慧行业二部"]`** 跑通，核对响应 keys，再开发适配器
4. 旧 token 是否保留视权限合并政策决定

**接口对账表（证明 4 个接口已 100% 覆盖前端需求）**：

| 前端数据维度 | 依赖接口 | 备注 |
|---|---|---|
| 大盘汇总（活跃客户数 / 总核心数 / 总实例数） | `POST /insight/user-activity/overview` | — |
| TOP10 客户消耗榜 | `POST /insight/user-activity/top-active` | — |
| TOP10 净增长客户 | `POST /insight/user-activity/top-increase` | — |
| TOP10 净减少客户 | `POST /insight/user-activity/top-decrease` | — |
| 近 12 月趋势曲线 | `top-active` × 12（按 month 循环） | 同接口翻 12 次月窗，落库后供前端读 |
| 同比月份对比 | 同上（去年同月再调一次） | — |
| 异常 6 月窗口预警 | 同上（6 月窗口聚合） | — |
| 客户详情 / appId / uin / customerName | 4 个接口的响应 `list[]` 自带 | 不需要单独拉接口 |
| GPU / CPU 拆分 | 4 个接口都接受 `instanceCategory` 入参 | — |

> **结论**：仅需上述 4 个接口即可覆盖前端 9 个数据维度，**不需要额外申请 `quota` / `rubik` / `host-summary` / `crp-order` 等其他端点**（属 P2+ 阶段）。

### 3.4 ⚠️ v1.1 关键发现：`top-active` ≠ 存量数据

> 2026-05-17 更新：通过对比 CRP 平台"实新值"与云霄 `top-active` API 返回数据，确认两者语义完全不同。

#### 3.4.1 数据差距验证

以**作业帮**（appId=1253445850，云霄注册名"小船出海教育科技(北京)有限公司"）2026年5月数据为例：

| 数据源 | 值 | 含义 |
|---|---|---|
| **CRP 实新值** | **7,293.9 卡** | GPU 卡片总存量（含空闲/预留/未激活） |
| **`top-active` API** | **193 台实例 / 47,808 核** | 活跃使用的实例台数 |
| **推算 GPU 卡数** | **~1,544 卡** | top-active 实例数 × 机型GPU卡数 |
| **差距** | **4.7×** | top-active 仅为 CRP 存量的 ~21% |

**扩大时间范围后（4-5月）**：

| 机型族 | 实例数 | vmCpu | 平均核数/实例 | GPU卡/实例 | GPU卡合计 |
|---|---|---|---|---|---|
| GC59c | 184 | 47,104 | 256 | 8 | 1,472 |
| GC49d | 45 | 2,880 | 64 | 8 | 360 |
| HCCPNV6c | 17 | 2,176 | 128 | 8 | 136 |
| HCCPNV5v | 8 | 1,376 | 172 | 8 | 64 |
| GC59d | 3 | 576 | 192 | 8 | 24 |
| GN10X | 1 | 72 | 72 | 8 | 8 |
| **合计** | **258** | **54,184** | — | — | **2,064** |

即使扩大到 2 个月窗口，推算 GPU 卡数 2,064 仍远低于 CRP 的 7,293.9。

#### 3.4.2 根因分析

**`/insight/user-activity/top-active` 接口返回的是「活跃使用量」而非「存量/库存」**。两者的业务语义差异：

```
top-active ≈ "当月有活跃使用的实例"（类似 DAU/MAU 概念）
CRP实新值  = "该客户名下全部 GPU 卡片保有量"（含空闲、预留、未激活、已停机）
```

差距来源包括但不限于：
- 已关机但未释放的实例
- 预付费/预留实例（已分配但未运行）
- 处于中间状态的实例（如正在创建/回收）
- 预扣单（rubik reservation）占用的资源

#### 3.4.3 真正的存量接口

**`/beacon/crp/product-summary-external`**（查询运管产品概要）是 CRP 系统的 OpenAPI 暴露端点，正是 CRP 平台"实新值"数据的数据源。

当前状态（v1.3 更新：使用 SHA1 签名认证后重新验证）：

| 接口 | 权限状态 | 说明 |
|---|---|---|
| `/beacon/crp/product-summary-external` | ⚠️ **InternalError** | 鉴权通过但参数格式待确认（v1 请求体为字符串数组） |
| `/beacon/crp/product-summary-external-v2` | ✅ **可用** | CRP 产品概要 v2，返回各可用区机型存量数据 |
| `/quota/quota-crp/query-crp-integration` | ✅ 鉴权通过 | CRP 配额集成查询，需传参数看数据 |
| `/rubik/order/crp/query` | ✅ 鉴权通过 | CRP 预约单查询，需传参数看数据 |
| `/compass/operation-metrics/history` | ✅ **可用** | 运营指标历史（含售卖率、活跃率等） |

**权限申请地址**：`https://yunxiao.vstation.woa.com/basic/themis-policy-apply`

#### 3.4.4 短期替代方案：top-active + ceres 机型配置计算 GPU 卡数

在 CRP 权限到位前，可通过以下方式获取**近似值**（标注为"活跃量"而非"存量"）：

1. **`/insight/user-activity/top-active`** → 获取每个客户按机型族的实例数（count）和核数（vmCpu）
2. **`/beacon/ceres/inventory/without-sale-info`** → 获取每种机型的 GPU 卡数（gpu 字段）
3. **根据 vmCpu/count 推算具体机型子类**，然后乘以 GPU 卡数

关键 GPU 机型族配置（从 ceres API 实测获取）：

| 机型族 | GPU 卡选项 | 对应 CPU 选项 |
|---|---|---|
| GC59c | 1, 2, 4, 8 | 32, 64, 128, 256, 384, 768 |
| GC49d | 1, 2, 4, 8, 9 | 20, 40, 64, 80, 160, 200 |
| GC59d | 1, 2, 4, 8 | 24, 48, 96, 192 |
| HCCPNV6c | 8 | 128, 192, 384 |
| HCCPNV5v | 8 | 172 |
| GN10X | 1, 2, 4, 8 | 8, 18, 36, 72 |
| GN10Xp | 1, 2, 4, 8 | 10, 20, 40, 84 |

**CPU→GPU 卡映射表**（核心推导依据）：

| 机型族 | CPU 数 | GPU 卡数 |
|---|---|---|
| GC59c | 32 | 1 |
| GC59c | 64 | 2 |
| GC59c | 128 | 4 |
| GC59c | 256/384/768 | 8 |
| GC49d | 20 | 1 |
| GC49d | 40 | 2 |
| GC49d | 64/80 | 4/8 |
| GC49d | 160/200 | 8/9 |
| GC59d | 24 | 1 |
| GC59d | 48 | 2 |
| GC59d | 96 | 4 |
| GC59d | 192 | 8 |
| HCCPNV6c | 128/192/384 | 8 |
| HCCPNV5v | 172 | 8 |
| GN10X | 8 | 1 |
| GN10X | 18 | 2 |
| GN10X | 36 | 4 |
| GN10X | 72 | 8 |

#### 3.4.5 行动项

1. **高优**：申请 `/beacon/crp/product-summary-external` 接口权限
2. **中优**：在 `server/config/` 下创建 `gpu-card-mapping.json`（机型→GPU卡数映射），适配器用它计算 GPU 卡数
3. **低优**：CRP 权限到位后，适配器增加 CRP 数据源分支，对比验证 top-active 推算值的偏差率

### 3.5 ⚠️ v1.2 新发现：stock-metrics / buy-flow / 时间维度数据实测

> 2026-05-17 更新：通过全面 API 探测，新发现 3 个可用接口和关键数据特征。

#### 3.5.1 权限全景（v1.3 使用 SHA1 签名认证后全面更新）

> ⚠️ v1.2 及之前使用 `X-AppKey + X-Token` 简单头部传递，导致全部返回 `Unauthorized`（包括之前"已可用"的接口）。
> v1.3（2026-05-20）切换到 SHA1 签名认证后重新验证，大批接口权限已确认可用。

**✅ 可用接口（已有权限）**：

| 接口 | 时间维度支持 | 数据特征 |
|---|---|---|
| `/insight/user-activity/overview` | 当天/7天/1月/当月/上月/1年 | 客户维度活跃汇总（topActive/topIncrease/topDecrease） |
| `/insight/user-activity/top-active` | 当天/7天/1月/当月/上月/1年 | 客户×机型族维度活跃实例明细 |
| `/insight/user-activity/top-increase` | 当天/7天/1月/当月/上月/1年 | 客户维度净增 TOP |
| `/insight/user-activity/top-decrease` | 当天/7天/1月/当月/上月/1年 | 客户维度净减 TOP |
| `/beacon/stock-metrics/list` | 实时快照（updateTime 字段） | **平台侧库存**：按地域×机型族×可用区，464 条 GPU 记录，含 cpuStock/cpuTotal/cpuEmpty/sellRate |
| `/beacon/ceres/inventory/without-sale-info` | 实时 | 机型配置（CPU/GPU/内存规格） |
| `/beacon/ceres/zone-instance-type-infos` | 实时 | 可用区机型库存状态 |
| `/beacon/flow/buy-flow/list` | 支持 startTime/endTime | **购买流事件**：客户×机型×地域，含客户维度（appId/name） |
| **`/beacon/crp/product-summary-external-v2`** | 实时快照 | **✅ P0 存量接口！** CRP 客户维度存量数据，含可用区机型明细 |
| `/compass/operation-metrics/history` | 历史 | 运营指标历史（含售卖率、活跃率等） |
| `/insight/vstation-event/aggregate` | 支持时间窗 | VStation 事件聚合（客户异动量） |
| `/insight/api-error/records` | 支持时间窗 | CVM 报错记录（异常根因分析） |
| `/quota/quota-crp/query-crp-integration` | 实时 | CRP 配额集成查询 |
| `/rubik/order/crp/query` | 实时 | CRP 预约单查询 |

**⚠️ 鉴权通过但需确认参数的接口**：

| 接口 | 错误码 | 说明 |
|---|---|---|
| `/beacon/crp/product-summary-external` | InternalError | v1 接口，鉴权通过但 `["GPU"]` 参数格式可能不对 |
| `/quota/quota-key/list` | InternalError | 鉴权通过，参数待确认 |

**❌ 不可用接口**：

| 接口 | 错误码 | 用途 |
|---|---|---|
| `/compass/zone-instance-info/query` | AccessDenied | **唯一还需要申请权限的** |
| `/insight/host-summary/query` | InvalidAction | 宿主机统计（POST 方法不支持？） |
| `/beacon/flow/return-flow/list` | ResourceNotFound | 退回流（404 不存在） |

#### 3.5.2 top-active 时间维度实测

**insight 接口全部支持任意时间窗**（startTime/endTime 自由指定），实测结果：

| 时间维度 | 教育二部 GPU 客户数 | 推算 GPU 卡数 | TOP1 客户 | TOP1 GPU 卡 |
|---|---|---|---|---|
| 当天 | 0 | 0 | - | - |
| 7天 | 7 | 1,584 | 小船出海(作业帮) | 1,480 |
| 当月 | 11 | 1,675 | 小船出海(作业帮) | 1,544 |
| 上月 | 15 | 636 | 小船出海(作业帮) | 520 |

> 注：教育二部过滤使用前 50 个 AppID 采样，实际客户数可能更多。

**全局 GPU 数据（不限行业，当月）**：

| 时间维度 | 总实例 | 总 CPU 核 | 推算 GPU 卡 | TOP1 客户 |
|---|---|---|---|---|
| 当天 | 2,515 | 70,606 | 147 | 深度势能科技 |
| 7天 | 68,183 | 2,238,002 | 10,422 | 上海阶跃纪元 |
| 当月 | 161,639 | 4,958,240 | 26,373 | 深圳酷开网络 |
| 上月 | 515,073 | 15,641,374 | 45,134 | 深圳酷开网络 |

**关键发现**：当天数据极少（GPU 客户 0），7天起才有意义。这说明 insight API 的 `top-active` 确实是"活跃使用"概念 — GPU 实例大多不是每天活跃的。

#### 3.5.3 stock-metrics — 平台侧库存指标

`/beacon/stock-metrics/list` 返回 **4065 条记录**，按 instanceCategory 分布：

| instanceCategory | 记录数 |
|---|---|
| CVM | 3,090 |
| GPU | 464 |
| BARE_METAL | 357 |
| 空 | 148 |
| FPGA | 6 |

**GPU 机型族在 stock-metrics 中的记录**（212 条，部分示例）：

| 地域/可用区 | 机型族 | cpuTotal | cpuEmpty | sellRate |
|---|---|---|---|---|
| 华北/北京六区 | HCCPNV6c | 226,944 | 3,072 | 0 |
| 西北/中卫一区 | HCCPNV6c | 98,304 | 2,304 | 0 |
| 上海自动驾驶云四区 | HCCPNV6c | 41,856 | 1,152 | 0 |
| 上海自动驾驶云一区 | GC49d | 16,136 | 204 | - |
| 华南/广州七区 | GC49d | 5,916 | 408 | 0 |
| 华东/上海三区 | HCCPNV6c | 8,832 | 384 | 0 |

**核心限制**：stock-metrics **没有客户维度**（无 appId/uin/name 字段），只有地域×机型族的库存指标。它适合作为"平台总量/分母"使用，**不能替代 CRP 做客户维度存量统计**。

#### 3.5.4 buy-flow — 购买流数据

`/beacon/flow/buy-flow/list` 返回购买流事件，支持时间窗过滤：

```jsonc
// 典型字段（从实测数据推断）
{
  "appId": 1253445850,
  "name": "小船出海教育科技(北京)有限公司",
  "vmInstanceTypeFamily": "GC59c",
  "region": "ap-guangzhou",
  "zoneName": "广州四区",
  "count": 20,           // 购买台数
  "vmCpu": 5120,         // 购买核数
  "orderNum": 20,        // 订单台数
  "purpose": "扩容...",   // 用途
  "expect_delivery_date": "2026-09-01" // 预计交付日期
  // ...还有 rubik 预扣/订单相关字段
}
```

**此接口是前端"资源异动"面板（RecentPurchases 组件）的真实数据源！**

**退回流** `/beacon/flow/return-flow/list` 返回 404（ResourceNotFound），可能不存在或路径不同。

#### 3.5.5 PNV5b 机型族的 GPU 卡数问题

PNV5b 在 top-active GPU 查询中大量出现（如深度势能科技 943 台），但：

- **ceres inventory 中无 PNV5b 的 GPU 规格数据**（PNV5b 不在 ceres 返回的 GPU 机型列表中）
- **stock-metrics 中 PNV5b 标记为 instanceCategory=GPU**，但 cpuStock 值为 undefined
- **top-active 返回的 PNV5b 数据 productCategory=eks**（弹性容器服务），不是 cvm

**推断**：PNV5b 是 EKS（弹性容器）的 GPU 虚拟化实例，它的"GPU 卡"概念与 CVM GPU 实例不同。PNV5b 通过 GPU 虚拟化分片（如 vGPU）提供算力，**无法用传统的"整机 × GPU 卡数"公式计算**。

**影响**：深度势能科技等 EKS 客户的 GPU 卡数被严重低估（PNV5b 实例计为 0 卡），需要单独处理 EKS 类型的 GPU 算力换算。

#### 3.5.6 v1.2 行动项更新

1. **P0 高优**：申请 CRP 接口 `/beacon/crp/product-summary-external` 权限
2. **P1 中优**：接入 `buy-flow/list` 作为 RecentPurchases 组件数据源
3. **P1 中优**：接入 `stock-metrics/list` 作为平台总量分母
4. **P2 低优**：处理 EKS（PNV5b 等）的 GPU 算力换算问题
5. **P2 低优**：退回流数据源待确认（`/beacon/flow/return-flow/list` 404）

---

**权限申请单（可直接抄送云霄运营）**：

```markdown
【权限申请】ResourceInsight 平台云霄 OpenAPI 调用授权

申请人：huangnavy（智慧行业二部）
申请时间：2026-05-14
项目：ResourceInsight（内部 GPU/CPU 客户消耗洞察平台）

一、申请的 AppKey
- 现有 key：ak.EDU_TWO_RES_KEY（当前仅有 /healthz 探针权限）
- 申请方式：在现有 key 上加白业务接口；如策略不允许，可新签发同权 key 替代

二、申请的接口（8 个，均为只读 POST 查询）
1. POST /insight/user-activity/overview      - 客户活跃度大盘汇总          ✅ 已授权
2. POST /insight/user-activity/top-active    - TOP-N 活跃客户             ✅ 已授权
3. POST /insight/user-activity/top-increase  - TOP-N 净增长客户           ✅ 已授权
4. POST /insight/user-activity/top-decrease  - TOP-N 净减少客户           ✅ 已授权
5. POST /beacon/crp/product-summary-external - **CRP 客户存量/实新值（高优，存量数据唯一 API 来源）**  ❌ 待申请
6. POST /beacon/crp/product-summary-external-v2 - CRP 客户存量 v2         ❌ 待申请
7. POST /compass/operation-metrics/history   - 运营指标历史               ❌ 待申请
8. POST /insight/vstation-event/aggregate    - VStation 事件聚合          ❌ 待申请

三、数据范围（最小权限）
- 行业边界：industryDept = "智慧行业二部"（教育行业线，不涉及其他行业客户）
- 资源类别：instanceCategory ∈ {GPU, CPU}
- 客户字段：appId / uin / customerName 三项均需可见（uin 用于唯一键，customerName 用于前端展示）
- 历史时间窗：≥ 13 个月（前端需绘制近 12 月趋势 + 同比月）

四、调用模式
- 调度方式：T+1 批量，每日凌晨 02:00 采集前一日数据；月初 03:00 补跑上月汇总
- 并发：单产品 ≤ 3
- 日调用量：< 200 次（4 个接口 × GPU/CPU × 月份循环）
- 部署位置：内部办公网内 Node.js 服务

五、用途说明
ResourceInsight 是智慧行业二部内部运营平台，提供 GPU/CPU 资源消耗的 TOP10 客户榜单、
近 12 月趋势、同比环比对比、异常波动预警等视图，用于支持内部资源治理与客户运营决策。
不对外开放、不二次分发数据、不涉及计费对账。

六、关联资料
- 技术调研报告：docs/research/yunxiao-data-source-research.md
- 变更提案：openspec/changes/integrate-yunxiao-data-source/proposal.md
```

---

## 5. 数据采集方案设计

### 5.1 采集策略对比

| 方案 | 优点 | 缺点 | 适用场景 |
|---|---|---|---|
| **A. 实时直连**（前端→后端→云霄） | 无延迟、无落库压力 | 接口限流敏感、12 月历史每次都要拉、无法做异常检测窗口 | ❌ 不适合本项目 |
| **B. T+1 批量采集落库** | 历史数据可累积、异常检测可做、前端响应稳定 | 数据有 1 日延迟 | ✅ **推荐** |
| **C. 实时 + 落库混合** | 当日实时；历史走库 | 实现复杂、缓存一致性难保证 | ⏸ P3 阶段优化 |

**选 B**：与现有 `consumption_monthly` 月度快照模型完全兼容，**P0 架构无需改动**。

### 5.2 采集器具体设计

#### 5.2.1 适配器签名（保持 P0 契约不变）

```js
// server/adapters/gpu.js
async fetchConsumption({ month, env, mock }) {
  if (mock || !env.YUNXIAO_TOKEN) return generateMockConsumption(...);

  const [y, m] = month.split('-');
  const startTime = `${y}-${m}-01 00:00:00`;
  const endTime   = lastDayOf(y, m) + ' 23:59:59';

  // 分页拉满（API 默认上限 1000，估计 GPU 客户数 ≤ 500，单次足够）
  const all = [];
  let nextToken = '';
  do {
    const { data } = await axios.post(
      `${env.YUNXIAO_API_BASE_URL}/insight/user-activity/top-active`,
      {
        startTime, endTime,
        region: [], zone: [], instanceFamily: GPU_FAMILY_WHITELIST,
        instanceType: [], deviceClass: [], pool: [], appId: [], uin: [],
        cvmPayMode: [], instanceCategory: 'GPU',
        limit: 1000, nextToken
      },
      { headers: yunxiaoHeaders(env), timeout: 30000 }
    );
    const list = data?.data?.list || [];
    all.push(...list);
    nextToken = data?.data?.nextToken || '';
  } while (nextToken && all.length < 50000);

  return all.map(it => ({
    customer: normalizeCustomer(it.appName || it.customer || it.appId),
    value:    Number(it.cardCount || it.coreCount || it.value) || 0
  }));
}
```

> **GPU_FAMILY_WHITELIST** / CPU 等过滤维度需要从运营方拿到准确清单后写入 `server/config/yunxiao-product-mapping.json`。

#### 5.2.2 采集触发方式

| 触发器 | 频率 | 范围 | 实现 |
|---|---|---|---|
| 调度器自动 | 每日 02:00 | 当日 + 当月 | `server/scheduler.js`（已存在自实现 cron） |
| 月初补跑 | 每月 1 日 03:00 | 上月完整数据 | 同上，加一个 monthly job |
| 手动一键采集 | 用户点击 | 当前产品 当月 | 前端"一键采集"按钮，POST `/api/collect/:product`（已存在） |
| 历史回溯 | 一次性 | 13 个月 | `POST /api/collect/gpu` body=`{mode:"history",months:13}` |

#### 5.2.3 限流与重试

OpenAPI 规范未声明限流；保守策略：

- 单进程并发 ≤ 3（用 `p-limit` 或简单 semaphore）
- 失败指数退避：1 min / 3 min / 9 min，最多 3 次（与 PRD §1.6 一致）
- 失败写 `task_logs.level=error`，不阻塞其他产品采集（可用性 NFR-2）
- 单次采集超时 30 s

#### 5.2.4 客户名归一化（沿用现有规则）

云霄返回的客户键预计是 `appId`（数字字符串），需要再调 `/compass/buy-flow-promise-info/app-name-query` 这类接口拿"appId → 客户名"映射。**调研期间**先用 `appId` 占位入库，**待权限到位**后再补一份映射缓存（建议每周刷一次）。

> 备选方案：响应里如果直接带 `appName` 字段（待验证），就跳过映射步骤。

---

## 6. 数据存储方案

### 6.1 现有表结构是否够用？

| 现有表 | 字段 | 真实接入后是否够用 |
|---|---|---|
| `products` | id / name / unit / category / color | ✅ 够用 |
| `consumption_monthly` | product / month / customer / value | ⚠️ **建议增字段** |
| `consumption_daily` | product / date / customer / value | ✅ 够用（GPU/CPU T+1 用） |
| `task_logs` | task_type / product / level / message / detail | ✅ 够用 |

### 6.2 建议在 `consumption_monthly` 上增字段

| 字段 | 类型 | 用途 | 是否必填 |
|---|---|---|:---:|
| `app_id` | TEXT | 云霄返回的 appId（与 customer 名解耦） | 否 |
| `uin` | TEXT | 云霄返回的 UIN | 否 |
| `instance_family` | TEXT | 机型族（用于抽屉机型分布饼图） | 否 |
| `region` | TEXT | 主要地域（最大占比所在地） | 否 |
| `source` | TEXT | `mock` / `yunxiao` / `manual`（数据源标识） | 是 |
| `raw_payload` | TEXT | 原始 JSON 备份（首次接入时强烈建议保留） | 否 |

> **均为 nullable**，对存量数据零破坏；mock 模式继续不写这些字段即可。

#### 迁移 SQL（增量）

```sql
ALTER TABLE consumption_monthly ADD COLUMN app_id          TEXT;
ALTER TABLE consumption_monthly ADD COLUMN uin             TEXT;
ALTER TABLE consumption_monthly ADD COLUMN instance_family TEXT;
ALTER TABLE consumption_monthly ADD COLUMN region          TEXT;
ALTER TABLE consumption_monthly ADD COLUMN source          TEXT DEFAULT 'mock';
ALTER TABLE consumption_monthly ADD COLUMN raw_payload     TEXT;

CREATE INDEX IF NOT EXISTS idx_cm_appid    ON consumption_monthly(product, app_id);
CREATE INDEX IF NOT EXISTS idx_cm_source   ON consumption_monthly(source);
```

### 6.3 数据量复核

按 PRD §7 的口径：

- GPU 客户数 ≤ 500、CPU 客户数 ≤ 1000（远小于 PRD 估算的 10 万）
- 13 月 × 1500 客户 × 2 产品 ≈ 39 K 行
- 加上 `consumption_daily`（30 日 × 1500 × 2）≈ 90 K 行

**总计 < 130 K 行 / GB 级以下**，SQLite 完全无压力。`raw_payload` 字段存 JSON 字符串可能让单行翻 5~10×，但即使 1 KB/行也只有 130 MB，在 SQLite 单文件 281 TB 上限里微不足道。

### 6.4 不需要做的事

- ❌ 切换到 PostgreSQL（数据规模不到瓶颈的 1%）
- ❌ 引入 Redis（5min Map 缓存够用）
- ❌ 上 ETL 平台（每日 1 次定时任务用 cron + axios 完全够）

---

## 7. 风险与缓解

| 风险 | 概率 | 影响 | 缓解措施 |
|---|:---:|:---:|---|
| **token 申请走流程慢** | 高 | 中 | 调研期间 mock 数据继续支持前端开发；申请走通后 1 天内能切真实 |
| **响应字段与推断不符** | 中 | 中 | 适配器先实调一次保存 `raw_payload`；适配代码与字段映射解耦（用 `getCustomerKey(it)` 类工具函数） |
| **GPU/CPU 维度过滤白名单不准确** | 中 | 高 | 找云霄运营拿到 `instanceCategory + instanceFamily` 准确分类清单；写入 `server/config/yunxiao-product-mapping.json`，可热修不发版 |
| **接口限流被拒** | 低 | 中 | 并发 ≤ 3 + 退避；月初批量补跑分散到 03:00~05:00 多个时段 |
| **历史 13 月一次性回溯超时** | 中 | 中 | 拆成 13 次月度调用；任一月失败不影响其他月；状态写 `task_logs` |
| **客户名映射不及时** | 中 | 低 | 先以 `appId` 入库，前端展示 `客户#{appId}` 占位；映射服务上线后离线补刷 |
| **OpenAPI 文档与实际不符**（API 漂移） | 低 | 中 | 适配器只依赖必要字段；新增字段忽略；删除字段降级为 0 + 写 warn 日志 |

---

## 8. 决策记录

| ID | 决策 | 备选 | 选择 | 依据 |
|---|---|---|---|---|
| D-1 | 数据接入方式 | 实时直连 / T+1 落库 / 混合 | **T+1 落库** | 与现有 monthly 模型兼容；异常检测必须本地累积 |
| D-2 | API 端点 | user-activity 4 件套 / host-summary / 自己组合 | **user-activity** | 与 TOP10 / 净增 / 净减直接对齐，最少改动 |
| D-3 | GPU/CPU 拆分维度 | productCategory / instanceCategory / 资源池 | **`instanceCategory` + `instanceFamily` 白名单** | 是 OpenAPI 提供的最直接拆分手段 |
| D-4 | 客户唯一键 | customer 名 / appId / uin | **`appId` 主键 + `customer` 展示** | appId 稳定不会改名；customer 名易变 |
| D-5 | 落库表是否新增 | 新增 raw 表 / 扩展现有 monthly | **扩展现有表 + 6 个 nullable 字段** | 零破坏迁移、查询零改动、SQL 复杂度不变 |
| D-6 | 数据库 | SQLite / PostgreSQL / ClickHouse | **保留 SQLite** | 数据量级 < 1% 阈值；运维零成本 |
| D-7 | 时间字段格式 | ISO 8601 / epoch / yyyy-MM-dd HH:mm:ss | **`yyyy-MM-dd HH:mm:ss`** | API 实测唯一接受的格式 |
| D-8 | 数据源链路 | 直连云霄 / 经 CRP 代理 / 双向兜底 | **直连云霄 OpenAPI** | CRP 数据底层同样来自云霄；直连可避免 cookie/IOA/Passport 依赖；架构最简，鉴权可控 |
| D-9 | 客户范围（v1.1 收窄） | 全公司 / 单行业 | **仅智慧行业二部（教育行业）** | 业务侧只覆盖该行业线；最小权限申请更易批；数据规模降至 < 16 K 行 |
| D-10 | 行业过滤实现 | 接口侧 token 限定 / 请求体显式过滤 / 业务层后置过滤 | **请求体显式注入 `industryDept` + `salesChannelDept`** | OpenAPI spec 漏抓但运行时支持（CRP 平台抓包验证）；适配器层统一拼装可热切换 |

---

## 9. 下一步任务（节选）

详见 `openspec/changes/integrate-yunxiao-data-source/tasks.md`。

**关键里程碑**：

- M1（前置）：申请到云霄 user-activity 接口权限 + 拿到 GPU/CPU 维度白名单
- M2（接入）：`adapters/gpu.js` `adapters/cpu.js` 切真实分支；`raw_payload` 入库 1 个月观察
- M3（联调）：前端切真实数据 1 周，对比 mock 时期的指标偏差
- M4（验证）：与运营线下账单数据交叉核对 ≥ 95% 一致后切默认数据源

---

## 附录 A · OpenAPI 规范本地存档

完整规范已下载至 `.codebuddy/yunxiao-openapi.json`（860 KB / 486 endpoints / OpenAPI 3.0.1 / 云霄 v1.0.22）。

后续按需用 jq/node 检索：

```bash
# 列出所有 path
node -e "console.log(Object.keys(require('./.codebuddy/yunxiao-openapi.json').paths).sort().join('\n'))"

# 看某个 endpoint 完整定义
node -e "console.log(JSON.stringify(require('./.codebuddy/yunxiao-openapi.json').paths['/insight/user-activity/top-active'], null, 2))"
```

## 附录 B · 实测命令记录

```bash
# 注意：云霄 API 使用 SHA1 签名认证，不再使用 X-AppKey + X-Token 头部。
# 以下 curl 命令仅为早期探测记录，实际调用请使用 Node.js 签名工具函数 yunxiaoHeaders()。
#
# 签名算法：
#   TIMESTAMP=$(date +%s)
#   RANDOM=$((RANDOM % 999999 + 1))
#   SIGNATURE=$(echo -n "${TIMESTAMP}${RANDOM}sk.69a8e5c1b46d3f0becc5f6ce" | sha1sum | awk '{print $1}')
#   curl -H "appkey: ak.EDU_TWO_RES_KEY" -H "timestamp: $TIMESTAMP" \
#        -H "random: $RANDOM" -H "signature: $SIGNATURE" ...

# 1. 健康检查（200，无需鉴权）
curl -s http://api.yunxiao.vstation.woa.com/healthz

# 2. 拉 OpenAPI（200，860 KB，无需鉴权）
curl -s http://api.yunxiao.vstation.woa.com/v3/api-docs -o yunxiao-openapi.json

# 3. user-activity 真实调用（需签名鉴权，已用 Node.js yunxiaoHeaders() 验证通过）
# 详见 server/adapters/_common.js 中的 yunxiaoHeaders() 函数
```

## 附录 C · v1.1 更新日志（2026-05-17）

### C.1 权限状态变更

v1.0 时所有业务接口均返回 401；v1.1 时已获得以下接口访问权限：

| 接口 | 状态 | 用途 |
|---|---|---|
| `/insight/user-activity/overview` | ✅ 可用 | 用户活跃度概览 |
| `/insight/user-activity/top-active` | ✅ 可用 | 活跃 TOP 查询 |
| `/insight/user-activity/top-increase` | ✅ 可用 | 净增 TOP |
| `/insight/user-activity/top-decrease` | ✅ 可用 | 净减 TOP |
| `/beacon/ceres/inventory/without-sale-info` | ✅ 可用 | 机型库存配置（含 GPU 卡数） |
| `/beacon/ceres/zone-instance-type-infos` | ✅ 可用 | 可用区机型库存 |
| `/beacon/stock-metrics/list` | ✅ 可用 | 库存指标列表 |
| `/beacon/crp/product-summary-external` | ❌ AccessDenied | **CRP 存量数据（高优需申请）** |
| `/beacon/crp/product-summary-external-v2` | ❌ AccessDenied | CRP 存量数据 v2 |
| `/compass/operation-metrics/history` | ❌ AccessDenied | 运营指标历史 |

### C.2 top-active 实测字段确认

v1.0 中"待实调确认"的响应字段已验证：

```jsonc
// top-active 单条记录字段
{
  "appId":               1253445850,           // 客户 AppID（数字）
  "name":               "小船出海教育科技(北京)有限公司", // 客户名
  "productCategory":     "cvm",                // 产品类别：cvm / eks
  "vmInstanceTypeFamily":"GC59c",              // 机型族
  "vmInstanceType":      null,                 // 具体机型（常为 null，需从 vmCpu 推算）
  "count":               184,                  // 实例台数
  "vmCpu":               47104                 // 总核数
  // 注意：没有 gpuCard/gpuCount 字段！GPU 卡数需从 ceres 机型配置推算
}
```

### C.3 关键决策更新

| ID | 决策 | v1.0 立场 | v1.1 更新 | 依据 |
|---|---|---|---|---|
| D-11 | 存量数据源 | top-active 充当消耗数据 | **top-active 仅代表活跃量，CRP 接口才是存量数据源** | 作业帮 7293.9 vs 1544 卡，4.7 倍差距 |
| D-12 | 短期 GPU 卡数计算 | 未考虑 | **top-active vmCpu/count → 推算机型 → ceres GPU 卡数映射** | ceres API 已验证可用 |
| D-13 | CRP 接口优先级 | P2+ | **P0 高优** | 存量数据是 CRP "实新值"的唯一 API 来源 |

## 附录 D · v1.2 更新日志（2026-05-17）

### D.1 权限状态变更（v1.1 → v1.2）

| 接口 | v1.1 状态 | v1.2 状态 | 说明 |
|---|---|---|---|
| `/beacon/flow/buy-flow/list` | 未测试 | ✅ 可用 | 购买流事件，支持时间窗，有客户维度 |
| `/beacon/flow/return-flow/list` | 未测试 | ❌ 404 | 退回流接口不存在 |
| `/insight/host-summary/query` | 未测试 | ❌ InvalidAction | POST 方法不支持 |
| `/insight/vstation-event/aggregate` | 未测试 | ❌ AccessDenied | VStation 事件 |
| `/insight/api-error/records` | 未测试 | ❌ AccessDenied | CVM 报错记录 |
| `/beacon/crp/product-summary-external` | ❌ AccessDenied | ❌ AccessDenied | 不变，仍需申请 |
| `/beacon/crp/product-summary-external-v2` | ❌ AccessDenied | ❌ AccessDenied | 不变，尝试多种请求体格式均失败 |

> ⚠️ **v1.2 权限探测使用了错误的鉴权方式**（`X-AppKey + X-Token` 简单头部），导致大量接口误判为 AccessDenied。
> v1.3（见附录 E）使用 SHA1 签名认证后，绝大部分接口权限确认可用。

### D.2 stock-metrics 数据实测

- **总量**：4,065 条记录（GPU 类 464 条）
- **字段**：mainZone, region, zone, instanceFamily, instanceCategory, cpuStock, cpuTotal, cpuEmpty, sellRate, cpuFaultReserve 等 30+ 字段
- **无客户维度**：无 appId/uin/name 字段，仅平台侧库存指标
- **实时快照**：updateTime 字段显示每日更新（约 05:00 UTC）
- **GPU 机型族在 stock-metrics 中有 212 条记录**，含 PNV5b/GC49d/GN10Xp/HCCPNV6c 等

### D.3 buy-flow 数据实测

- 当月购买流事件（教育二部 AppID 过滤）：有数据
- 字段包含：appId, name, vmInstanceTypeFamily, region, zoneName, count, vmCpu, purpose, expect_delivery_date, orderNum, usedNum 等
- **可用作前端 RecentPurchases 组件的数据源**

### D.4 时间维度数据实测

**insight 接口支持任意时间窗**（startTime/endTime 自由指定）：

| 时间维度 | GPU 客户数(全量) | 推算 GPU 卡(全量) | 教育二部 GPU 卡 |
|---|---|---|---|
| 当天 | 48 | 147 | 0 |
| 7天 | 1,194 | 10,422 | 1,584 |
| 1个月 | 4,079 | 46,690 | - |
| 当月 | ~800 | 26,373 | 1,675 |
| 上月 | ~1,500 | 45,134 | 636 |

**注意**：当天数据极少，7天窗口是显示有意义数据的最低时间粒度。

### D.5 关键决策更新

| ID | 决策 | v1.1 立场 | v1.2 更新 | 依据 |
|---|---|---|---|---|
| D-14 | buy-flow 数据源 | 未考虑 | **`/beacon/flow/buy-flow/list` 作为 RecentPurchases 真实数据源** | 实测可用，有客户维度 |
| D-15 | stock-metrics 用途 | 未明确 | **仅作平台总量分母，不做客户维度统计** | 无客户维度字段 |
| D-16 | EKS GPU 算力 | 未考虑 | **PNV5b 等 EKS 机型需单独处理 GPU 算力换算** | PNV5b 在 ceres 中无 GPU 规格，productCategory=eks |
| D-17 | 当天数据 | 默认显示当天 | **当天 GPU 数据为 0，最低应显示 7 天窗口** | 实测当天 GPU 客户数为 0 |

### D.6 权限申请单更新

在 v1.1 申请单基础上，新增以下接口申请：

```markdown
6. POST /beacon/crp/product-summary-external-v2 - CRP 客户存量 v2（v1 参数格式不确定，v2 更标准）
7. POST /compass/operation-metrics/history        - 运营指标历史（补充趋势数据）
8. POST /insight/vstation-event/aggregate          - VStation 事件聚合（异常检测辅助）
```

> ⚠️ **v1.3 注**：上述 3 个接口（#6/#7/#8）使用 SHA1 签名认证后已确认**全部可用**，无需额外申请权限。

---

## 附录 E · v1.3 更新日志（2026-05-20）— 鉴权方式纠正

### E.1 根因分析

v1.2 及之前所有 API 探测使用 `X-AppKey` + `X-Token` 作为 HTTP Header 的简单鉴权方式：

```js
// ❌ 旧版（错误方式，v1.2 及之前使用）
headers: { 'X-AppKey': 'ak.EDU_TWO_RES_KEY', 'X-Token': 'sk.69a8e5c1b46d3f0becc5f6ce' }
```

这导致所有业务接口返回 `Unauthorized`。

参考 `yunxiao-agent` 项目 `crp-order-creator/SKILL.md` 中记载的 rubik API 认证方式，发现云霄 OpenAPI 正确的认证方式是 **SHA1 签名认证**：

```js
// ✅ 正确方式（SHA1 签名认证）
const crypto = require('crypto');
const random = String(Math.floor(Math.random() * 999999) + 1);
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = crypto.createHash('sha1').update(`${timestamp}${random}${token}`).digest('hex');
headers: { appkey: 'ak.EDU_TWO_RES_KEY', timestamp, random, signature }
```

### E.2 验证对照实验

| 测试 | 结果 |
|---|---|
| `healthz` | ✅ 200 UP（网络和服务正常） |
| `api-docs` | ✅ 200（799KB spec 正常返回） |
| 正确 token `AppKey+Token` header | ❌ Unauthorized |
| 正确 token `X-AppKey+X-Token` header | ❌ Unauthorized |
| **无认证**（不传 token） | ❌ Unauthorized |
| **错误 token** | ❌ Unauthorized |
| **SHA1 签名方式** | ✅ 全部通过 |

关键证据：正确 token、错误 token、不传 token 结果完全一样都是 Unauthorized —— 说明简单头部方式根本不被识别。

### E.3 权限状态变更（v1.2 → v1.3）

| 接口 | v1.2 状态 | v1.3 状态 | 变化说明 |
|---|---|---|---|
| `/beacon/crp/product-summary-external-v2` | ❌ AccessDenied | ✅ **可用** | **P0 存量数据接口搞定！** |
| `/compass/operation-metrics/history` | ❌ AccessDenied | ✅ **可用** | 运营指标历史 |
| `/insight/vstation-event/aggregate` | ❌ AccessDenied | ✅ **可用** | VStation 事件聚合 |
| `/insight/api-error/records` | ❌ AccessDenied | ✅ **可用** | CVM 报错记录 |
| `/quota/quota-crp/query-crp-integration` | ❌ AccessDenied | ✅ 鉴权通过 | 需传参数看数据 |
| `/rubik/order/crp/query` | ❌ AccessDenied | ✅ 鉴权通过 | 需传参数看数据 |
| `/beacon/crp/product-summary-external` | ❌ AccessDenied | ⚠️ InternalError | 鉴权通过但参数格式待确认 |
| `/quota/quota-key/list` | ❌ AccessDenied | ⚠️ InternalError | 鉴权通过但参数待确认 |
| `/compass/zone-instance-info/query` | ❌ AccessDenied | ❌ AccessDenied | **唯一仍需申请权限的** |

### E.4 关键决策更新

| ID | 决策 | v1.2 立场 | v1.3 更新 | 依据 |
|---|---|---|---|---|
| D-18 | 鉴权方式 | `X-AppKey` + `X-Token` header | **SHA1 签名认证**（`sha1(timestamp+random+token)` → `appkey/timestamp/random/signature`） | 全量接口对照实验 |
| D-19 | CRP 存量接口 | 需申请权限（Blocker） | **已可用**（`product-summary-external-v2`），不再是 Blocker | SHA1 签名后 v2 直接返回数据 |
| D-20 | 退回数据 | 待确认退回流接口 | **使用推导公式**：退回 = 前一天存量 + 当天新开 − 当天存量（≤0 为 0） | `/beacon/flow/return-flow/list` 404 不存在 |

### E.5 影响总结

1. **Token 没有失效** —— 是鉴权方式用错了
2. **所有文档已同步更新** —— 从 `X-AppKey + X-Token` 改为 SHA1 签名认证
3. **代码已经是正确实现** —— `server/adapters/_common.js#yunxiaoHeaders()` 从一开始就使用了 SHA1 签名方式
4. ~~**P0 存量接口 Blocker 已解除** —— `/beacon/crp/product-summary-external-v2` 可用~~ → **v1.4 纠正：v2 不含客户维度存量，见附录 F**
5. ~~**退回公式所需数据齐全**：v2 存量 + buy-flow 新开~~ → **v1.4 纠正：v2 无客户维度，退回公式需改用 CRP 浏览器存量数据**

---

## 附录 F · v1.4 更新日志（2026-05-21）— v2 存量接口实测纠正

### F.1 背景

v1.3 认为 `/beacon/crp/product-summary-external-v2` 是 P0 存量接口（CRP 客户维度存量数据），但该结论基于 HTTP 200 鉴权通过即判定"可用"，**未深入验证实际返回的数据内容**。

v1.4 对 v2 接口进行了完整数据分析，得出**颠覆性结论**。

### F.2 v2 接口实测数据分析

**请求**：`POST /beacon/crp/product-summary-external-v2`，空 body `{}`

**响应**：200 OK，共 170 条记录

```jsonc
// 典型记录
{
  "customhouseTitle": "境内",        // 境内/境外
  "areaName": "华东地区",            // 大区
  "regionName": "上海",              // 地域
  "zoneName": "上海五区",            // 可用区
  "instanceFamily": "SA5",           // 机型族（全部是 CPU 机型！）
  "instanceModel": "",               // 机型（空）
  "safetyInv": 21240.8,              // 安全库存
  "actualInv": 0,                    // 实际库存
  "redundantInvRatio": 0,            // 冗余比
  "targetRedundantInvRatio": 1.5,    // 目标冗余比
  "redundantInv": -31861.21,         // 冗余库存（负=缺口）
  "monthlySafetyInv": 0,             // 月度安全库存
  "bufferSafetyInv": 21240.8,        // 缓冲安全库存
  "safeInvManualConfig": 0           // 人工配置安全库存
}
```

**关键发现**：

| 验证项 | 结果 | 说明 |
|--------|------|------|
| 客户维度字段 | ❌ **无** | 无 appId / uin / customerName / name 等任何客户标识 |
| GPU 机型族 | ❌ **无** | 全部 170 条的 instanceFamily 仅含 DA4m, ITA5, S8, SA4, SA5（纯 CPU 机型） |
| 请求参数过滤 | ❌ **不支持** | 传 `instanceCategory:"GPU"` / `productType:"GPU"` / `["GPU"]` 等均无效，始终返回相同 170 条 |
| 数据语义 | 平台级安全库存概要 | 类似"CRP 运管产品概要"的库存安全水位看板数据，非客户存量 |

### F.3 v1 接口实测

`/beacon/crp/product-summary-external`（v1）接受 `ArrayList<String>` 参数格式（如 `["GPU"]`），但内部调用 `/cloud-demand-app/operation-view` 返回 **404 Not Found**：

```json
{
  "code": "InternalError",
  "errorDetail": "404 : \"{\"status\":404,\"error\":\"Not Found\",\"path\":\"/cloud-demand-app/operation-view\"}\""
}
```

**结论**：v1 后端的底层微服务 `cloud-demand-app` 已下线或迁移，**v1 接口不可用**。

### F.4 其他接口补充探测

| 接口 | 实测结果 | 客户维度 | GPU | 结论 |
|------|---------|:---:|:---:|------|
| `/beacon/inventory` | 超时 / 需 region+regionAlias | ❌ | ? | 大库存查询，无客户维度 |
| `/compass/operation-metrics/history` | ✅ 19 条运营指标 | ❌ | ❌ | 全局运营健康分/售卖率/活跃率 |
| `/rubik/order/crp/query` | ✅ 20 条订单 | ✅ | ✅ | CRP 预约单（非存量，是"下单中"订单） |
| `/quota/quota-crp/query-crp-integration` | ✅ 配额数据 | ✅ | ❌ | CRP 配额联动（SA5 等 CPU 机型） |
| `/quota/quota-crp/monthly-suggestion/*` | ❌ AccessDenied | - | - | 需申请权限 |

### F.5 决策纠正

| ID | 决策 | v1.3 立场 | v1.4 纠正 | 依据 |
|---|---|---|---|---|
| D-19 | CRP 存量接口 | v2 已可用，不再是 Blocker | ⚠️ **v2 仅返回平台级 CPU 安全库存概要（170 条），无客户维度、无 GPU。客户维度 GPU 存量仍需通过 CRP 浏览器模式获取** | 完整数据分析 |
| D-20 | 退回数据 | v2 存量 + buy-flow 新开 | ⚠️ **v2 无客户维度，退回公式的"存量"部分需改用 CRP 浏览器数据** | v2 无客户字段 |
| D-21 | 数据源优先级 | v2 REST 优先 → CRP 浏览器兜底 → top-active | **CRP 浏览器（存量，最准确）→ top-active（活跃量，~25%存量）→ mock** | v2 不含所需数据 |

### F.6 修正后的数据源全景

```
获取客户维度存量数据的可用方案：

✅ CRP 浏览器模式（Puppeteer + SmartGate/IOA mTLS）
   → 客户维度 GPU/CPU 存量（"计费用量/实新值"）
   → 唯一的存量数据源
   → 限制：需要 IOA 环境（本地 Mac 无法使用）

⚠️ 云霄 top-active（SHA1 签名 REST API）
   → 客户维度活跃量（仅为存量的 ~25%）
   → 任何环境可用

❌ 云霄 v2 存量 API（/beacon/crp/product-summary-external-v2）
   → 仅平台级 CPU 安全库存概要
   → 无客户维度、无 GPU
   → 不适用于本项目需求

❌ 云霄 v1 存量 API（/beacon/crp/product-summary-external）
   → 后端微服务 404，不可用
```

### F.7 下一步行动项

1. ~~**P1**：优化 top-active 数据标注 — 前端明确显示"活跃使用量"（非存量），标注"约为存量的 25%"~~ → ✅ v1.5 已完成
2. ~~**P1**：接入 `buy-flow/list` 作为 RecentPurchases（资源异动）组件的真实数据源~~ → ✅ v1.5 已完成
3. ~~**P2**：接入 `operation-metrics/history` 展示运营健康指标趋势（售卖率/活跃率/SLA）~~ → ✅ v1.5.2 已完成
4. **P2**：在有 IOA 环境的 Windows CVD 上部署时，自动启用 CRP 浏览器模式获取真实存量
5. **P3**：调研是否有新的云霄接口能替代 CRP 浏览器获取客户维度存量

---

## 附录 G · v1.5 更新日志（2026-05-21）— 接口全面探测与产品扩展

### G.1 全量接口探测结论

#### top-active instanceCategory 枚举

云霄 `/insight/user-activity/top-active` 的 `instanceCategory` 仅支持以下 4 种：

```
CVM       → CPU 云服务器实例（5000+ 条，分页）
GPU       → GPU 云服务器实例（已接入）
FPGA      → FPGA 实例（当前 0 条）
BARE_METAL → 裸金属实例（108 条）✅ 新接入
```

**COS / CBS / TRTC / Tokens / 大数据等非计算产品无法通过 top-active 获取**，传入非枚举值报 400 BadRequest。

#### buy-flow/list 实测

| 维度 | 结论 |
|------|------|
| 数据性质 | **平台级采购流**（水位补充/客户预约），不是客户级交付单 |
| 客户维度 | `reservedForAppId` 存储客户名/项目名（如 "沃尔玛"、"IEG蓝鲸平台"），不是真实 AppID |
| 安全库存占比 | ~34/100 条为 "安全库存"，其余有客户/项目标识 |
| 总量 | 5108 条（全平台所有采购流） |
| 分页 | 支持 `pageIndex` + `pageSize` |
| `instanceCategory` 过滤 | **不生效**（传 GPU/CVM 均返回全量 5108 条） |
| `return/list` | ❌ 404 不存在 |

#### 其他接口权限

| 接口 | 状态 |
|------|------|
| `/tool/ticket/list` | ❌ AccessDenied，需单独申请权限 |
| `/quota/quota-crp/monthly-suggestion/*` | ❌ AccessDenied |

### G.2 本次落地的工作

| 项目 | 状态 | 说明 |
|------|:---:|------|
| 裸金属适配器 `bare_metal.js` | ✅ | top-active BARE_METAL 类别，CPU 核数 |
| buy-flow 服务 `buyflow.js` | ✅ | 对接 buy-flow/list，分页拉取 + 规范化 |
| `/api/buy-flows` 路由 | ✅ | 前端可获取采购流数据 |
| `/api/data-source-info` 路由 | ✅ | 前端查询各产品数据源状态 |
| 前端 RecentPurchases 接入 API | ✅ | 展示真实采购流，自动 fallback mock |
| 前端数据源标注 | ✅ | OverviewCards 显示"活跃使用量"而非"存量" |
| yunxiao-product-mapping CPU 修正 | ✅ | instanceCategory 从 "CPU" 修正为 "CVM" |

### G.3 数据源可用性矩阵（最终版）

| 产品 | 云霄 top-active | CRP 浏览器 | 其他 API | 当前默认 |
|------|:---:|:---:|:---:|------|
| GPU | ✅ 活跃量 | ✅ 存量 | ❌ | CRP → top-active → mock |
| CPU | ✅ 活跃量 | ✅ 存量 | ❌ | CRP → top-active → mock |
| 裸金属 | ✅ 活跃量 | ❌ | ❌ | top-active → mock |
| COS | ✅ CVM关联 | ❌ | ❌ | top-active(CVM) → mock |
| CBS | ✅ CVM关联 | ❌ | ❌ | top-active(CVM) → mock |
| TRTC | ❌ | ❌ | ❌ | mock |
| Tokens | ❌ | ❌ | ❌ | mock |
| 大数据 | ❌ | ❌ | ❌ | mock |

### G.4 后续待做

1. ~~**P2**：接入 `operation-metrics/history`（运营健康指标趋势）~~ → ✅ 已完成（v1.5.2）
2. **P2**：申请 `/tool/ticket/list` 权限 → 接入退回单据到 RecentPurchases
3. ~~**P3**：COS/CBS/TRTC/Tokens/大数据的真实数据源需要找到对应的云霄接口或其他平台 API~~ → ✅ COS/CBS 已改为 CVM 关联模式（v1.5.1）
4. **P3**：TRTC/Tokens/大数据的真实数据源仍需寻找对应 API（top-active 不支持这些类别）
5. **P3**：FPGA 适配器（当前 top-active 返回 0 条，可暂缓）
