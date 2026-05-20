# 技术设计：云霄数据源接入

> 状态：📝 草稿 · 等待 P-1（权限）/ P-2（白名单）解锁后定稿

---

## 1. 整体调用链

```
┌─────────────┐  /api/collect/:product   ┌────────────────────┐
│   前端 UI    │ ───────────────────────► │ routes/collect.js  │
└─────────────┘                          └────────┬───────────┘
                                                  │
                                                  ▼
                              ┌──────────────────────────────────┐
                              │     services/collector.js        │
                              │  - 月份范围解析（current/history）│
                              │  - 调用对应 adapter              │
                              │  - 异常重试（1m/3m/9m）          │
                              │  - 写 task_logs                  │
                              └────────┬─────────────────────────┘
                                       │
                                       ▼
                              ┌──────────────────────────────────┐
                              │       adapters/gpu.js            │
                              │       adapters/cpu.js            │
                              │  统一契约：                       │
                              │   fetchConsumption({month,env,   │
                              │                     mock})       │
                              │   返回 [{customer, value, appId, │
                              │          uin, instanceFamily,    │
                              │          region, raw}]           │
                              └────────┬─────────────────────────┘
                                       │
                       USE_MOCK=true   │  USE_MOCK=false
                ┌──────────────────────┴──────────────────────┐
                ▼                                             ▼
   ┌─────────────────────┐                  ┌──────────────────────────┐
   │ generateMockCons-   │                  │  云霄 Open API           │
   │ umption（已有）      │                  │  POST /insight/user-     │
   └─────────────────────┘                  │       activity/top-active│
                                            └──────────────────────────┘
                                                          │
                                                          ▼
                              ┌──────────────────────────────────┐
                              │    consumption_monthly          │
                              │   + app_id / uin / instance_    │
                              │     family / region / source    │
                              │     / raw_payload               │
                              └──────────────────────────────────┘
```

---

## 2. 适配器实现（GPU 示例）

### 2.1 文件位置

`server/adapters/gpu.js`

### 2.2 完整签名

```js
const axios = require('axios');
const {
  normalizeCustomer,
  generateMockConsumption,
  yunxiaoHeaders,
  yunxiaoTimeFmt,
  productMapping
} = require('./_common');

module.exports = {
  id: 'gpu',
  name: 'GPU',
  unit: '卡',
  category: 'compute',
  color: '#8b5cf6',

  async fetchConsumption({ month, env, mock }) {
    // 1. mock 兜底（USE_MOCK=true 或缺少 token 时）
    if (mock || !env.YUNXIAO_TOKEN || !env.YUNXIAO_APPKEY) {
      return generateMockConsumption('gpu', month, { baseTotal: 15000, customerCount: 30 });
    }

    // 2. 构造时间窗口（云霄要求 yyyy-MM-dd HH:mm:ss）
    const { startTime, endTime } = yunxiaoTimeFmt(month);

    // 3. 加载 GPU 维度白名单
    const filter = productMapping.gpu;  // { instanceFamily: [...], deviceClass: [...] }

    // 4. 分页拉取
    const all = [];
    let nextToken = '';
    let pageCount = 0;
    const MAX_PAGES = 50;     // 单月最多 50K 客户，远超实际

    do {
      const requestBody = {
        startTime, endTime,
        region: [], zone: [],
        instanceFamily: filter.instanceFamily,
        instanceType: [],
        deviceClass: filter.deviceClass,
        pool: [], appId: [], uin: [], cvmPayMode: [],
        instanceCategory: 'GPU',
        // 行业过滤（v1.1 客户范围收窄到智慧行业二部）
        // OpenAPI spec 漏抓但运行时支持，参考 CRP 平台抓包验证
        industryDept:     filter.industryDept     || ['智慧行业二部'],
        salesChannelDept: filter.salesChannelDept || ['智慧行业二部'],
        limit: 1000,
        nextToken
      };

      const { data } = await axios.post(
        `${env.YUNXIAO_API_BASE_URL}/insight/user-activity/top-active`,
        requestBody,
        { headers: yunxiaoHeaders(env), timeout: 30000 }
      );

      if (!data?.success) {
        throw new Error(`yunxiao GPU api failed: ${data?.code} ${data?.message}`);
      }

      const list = data.data?.list || [];
      all.push(...list);
      nextToken = data.data?.nextToken || '';
      pageCount++;
    } while (nextToken && pageCount < MAX_PAGES);

    // 5. 字段映射（具体字段名以首次实调结果为准；下面是基于 OpenAPI 推断）
    return all.map(it => ({
      customer:        normalizeCustomer(it.appName || `客户#${it.appId || it.uin}`),
      value:           Number(it.cardCount ?? it.gpuCount ?? it.value) || 0,
      appId:           String(it.appId || ''),
      uin:             String(it.uin || ''),
      instanceFamily:  it.instanceFamily || null,
      region:          it.region || null,
      raw:             it     // 首月接入时让 collector 写入 raw_payload
    }));
  }
};
```

### 2.3 CPU 与 GPU 的差异

| 字段 | GPU | CPU |
|---|---|---|
| `instanceCategory` | `'GPU'` | `'CPU'`（或留空，靠 instanceFamily 过滤） |
| `productMapping.gpu.instanceFamily` | GPU 卡型族（GN7/GN10X/PNV4/...） | CPU 通用族（S/SA/M/MA/...） |
| `value` 字段 | `cardCount`（卡数） | `coreCount`（核数） |
| `unit` | `卡` | `核` |

CPU 主体复用 GPU 实现，只换 4 处常量。

---

## 3. 配置文件

### 3.1 `server/config/yunxiao-product-mapping.json`（新增）

```json
{
  "_industryDeptDefault":     ["智慧行业二部"],
  "_salesChannelDeptDefault": ["智慧行业二部"],
  "gpu": {
    "instanceCategory": "GPU",
    "instanceFamily": ["GN7", "GN7vw", "GN10X", "GN10Xp", "PNV4", "GT4"],
    "deviceClass": ["GPU"],
    "industryDept":     ["智慧行业二部"],
    "salesChannelDept": ["智慧行业二部"]
  },
  "cpu": {
    "instanceCategory": "CPU",
    "instanceFamily": ["S5", "SA3", "S6", "M6", "MA3", "C6", "IT5"],
    "deviceClass": [],
    "industryDept":     ["智慧行业二部"],
    "salesChannelDept": ["智慧行业二部"]
  }
}
```

> ⚠️ 上表是**示例**，`instanceFamily` / `deviceClass` 实际值待云霄运营方提供后填入。
> `industryDept` / `salesChannelDept` 由 PRD §1.1 客户范围决定，**当前固定为「智慧行业二部」**；后续如扩展行业，仅改本配置即可，无需动代码（D-10）。

### 3.2 `.env`（更新 `.env.example`）

```bash
# ============== 云霄 Open API（直连，不经 CRP）==============
YUNXIAO_API_BASE_URL=http://api.yunxiao.vstation.woa.com
YUNXIAO_APPKEY=ak.xxxxxxxxxxxx
YUNXIAO_TOKEN=sk.xxxxxxxxxxxx

# 行业部门过滤（数据范围限定，PRD §1.1 边界）
# 默认 "智慧行业二部"（教育行业线）；多值用英文逗号分隔
YUNXIAO_INDUSTRY_DEPT=智慧行业二部
YUNXIAO_SALES_CHANNEL_DEPT=智慧行业二部

# ============== 数据源开关 ==============
# true = 全部走 mock；false = GPU/CPU 切真实，其他仍 mock
USE_MOCK=true

# ============== 采集调度 ==============
# 每日 02:00 触发；可临时关闭
SCHEDULER_ENABLED=true
SCHEDULER_CRON_DAILY=0 2 * * *
SCHEDULER_CRON_MONTHLY=0 3 1 * *
```

> **优先级**：`.env` 中的 `YUNXIAO_INDUSTRY_DEPT` 优先于 `yunxiao-product-mapping.json` 的 `industryDept` 字段；后者是兜底默认值。

---

## 4. 工具函数（`server/adapters/_common.js` 增量）

```js
const crypto = require('crypto');

/**
 * 构造云霄请求头（SHA1 签名认证，与 yunxiao-agent rubik API 同款）
 *
 * 签名算法：sha1(`${timestamp}${random}${token}`)
 * Header 字段：random / appkey / timestamp / signature
 *
 * ⚠️ 注意：不是旧版的 X-AppKey + X-Token 简单头部传递（早期调研版本已废弃）
 *
 * @param {object} env - process.env（需含 YUNXIAO_APPKEY、YUNXIAO_TOKEN）
 */
function yunxiaoHeaders(env) {
  const random = String(Math.floor(Math.random() * 999999) + 1);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sigStr = `${timestamp}${random}${env.YUNXIAO_TOKEN}`;
  const signature = crypto.createHash('sha1').update(sigStr).digest('hex');
  return {
    'Content-Type': 'application/json',
    random,
    appkey: env.YUNXIAO_APPKEY,
    timestamp,
    signature
  };
}

/**
 * 生成云霄要求的时间窗（yyyy-MM-dd HH:mm:ss）
 * @param {string} month 'YYYY-MM'
 */
function yunxiaoTimeFmt(month) {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();   // m 不减 1，因为 Date(y, m, 0) 拿到 m 月最后一天
  return {
    startTime: `${month}-01 00:00:00`,
    endTime:   `${month}-${String(lastDay).padStart(2, '0')} 23:59:59`
  };
}

/**
 * 行业过滤参数解析器（PRD §1.1 客户范围）
 * 优先级：.env > productMapping.<product> > 全局默认（智慧行业二部）
 * @param {object} env  - process.env
 * @param {string} product - 'gpu' | 'cpu' | ...
 * @returns {{ industryDept: string[], salesChannelDept: string[] }}
 */
function yunxiaoIndustryFilter(env, product) {
  const splitCsv = s => (s || '').split(',').map(x => x.trim()).filter(Boolean);

  const productCfg = (productMapping[product]) || {};
  const fallback = ['智慧行业二部'];

  const industryDept =
    splitCsv(env.YUNXIAO_INDUSTRY_DEPT)[0] ? splitCsv(env.YUNXIAO_INDUSTRY_DEPT)
    : (productCfg.industryDept || productMapping._industryDeptDefault || fallback);

  const salesChannelDept =
    splitCsv(env.YUNXIAO_SALES_CHANNEL_DEPT)[0] ? splitCsv(env.YUNXIAO_SALES_CHANNEL_DEPT)
    : (productCfg.salesChannelDept || productMapping._salesChannelDeptDefault || fallback);

  return { industryDept, salesChannelDept };
}

const productMapping = require('../config/yunxiao-product-mapping.json');

module.exports = {
  // ... 现有 normalizeCustomer / generateMockConsumption / pseudoRandom
  yunxiaoHeaders,
  yunxiaoTimeFmt,
  yunxiaoIndustryFilter,
  productMapping
};
```

> 适配器调用方式：
> ```js
> const { industryDept, salesChannelDept } = yunxiaoIndustryFilter(env, 'gpu');
> requestBody.industryDept     = industryDept;
> requestBody.salesChannelDept = salesChannelDept;
> ```

---

## 5. 数据库迁移

### 5.1 迁移脚本

`server/migrations/2026-05-yunxiao-fields.sql`

```sql
-- 给 consumption_monthly 增加 6 个 nullable 字段
ALTER TABLE consumption_monthly ADD COLUMN app_id          TEXT;
ALTER TABLE consumption_monthly ADD COLUMN uin             TEXT;
ALTER TABLE consumption_monthly ADD COLUMN instance_family TEXT;
ALTER TABLE consumption_monthly ADD COLUMN region          TEXT;
ALTER TABLE consumption_monthly ADD COLUMN source          TEXT DEFAULT 'mock';
ALTER TABLE consumption_monthly ADD COLUMN raw_payload     TEXT;

-- 索引
CREATE INDEX IF NOT EXISTS idx_cm_appid  ON consumption_monthly(product, app_id);
CREATE INDEX IF NOT EXISTS idx_cm_source ON consumption_monthly(source);
```

### 5.2 兼容性

| 维度 | 说明 |
|---|---|
| 存量数据 | 6 个新字段都 nullable，存量记录读出来 6 字段全 NULL，前端不展示 |
| 写入兼容 | 现有 mock 路径继续不写新字段，`source` 默认 `'mock'` |
| 查询兼容 | 现有 SQL 全部 `SELECT customer, value` 等显式字段，零改动 |
| 回滚 | SQLite 不支持 DROP COLUMN，回滚靠"忽略字段"即可 |

### 5.3 Upsert SQL 升级（兼容真实 / mock）

```sql
INSERT INTO consumption_monthly
  (product, month, customer, value, app_id, uin, instance_family, region, source, raw_payload)
VALUES
  (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(product, month, customer) DO UPDATE SET
  value           = excluded.value,
  app_id          = COALESCE(excluded.app_id, consumption_monthly.app_id),
  uin             = COALESCE(excluded.uin, consumption_monthly.uin),
  instance_family = COALESCE(excluded.instance_family, consumption_monthly.instance_family),
  region          = COALESCE(excluded.region, consumption_monthly.region),
  source          = excluded.source,
  raw_payload     = excluded.raw_payload,
  updated_at      = CURRENT_TIMESTAMP;
```

> 全部用参数化绑定（`db.prepare(sql).run(...params)`），符合 P0 安全规范。

---

## 6. 限流 / 重试 / 错误处理

### 6.1 单进程并发控制

```js
const pLimit = require('p-limit');
const yunxiaoLimit = pLimit(3);   // 同时最多 3 个云霄请求

// 调用处
await yunxiaoLimit(() => axios.post(...));
```

### 6.2 重试策略

复用现有 `services/collector.js` 重试机制：

| 第几次 | 等待 | 总耗时 |
|---|---|---|
| 1 失败 | 1 min | 1 min |
| 2 失败 | 3 min | 4 min |
| 3 失败 | 9 min | 13 min |
| 3 次都失败 | 写 `task_logs.level=error`，本次放弃 |

### 6.3 错误分类

| 错误码 | 处理 |
|---|---|
| `Unauthorized` | 直接 fail，写 `task_logs`，**不重试**（重试也没用） |
| `BadRequest` | 直接 fail，写 `task_logs`，**不重试**（参数错） |
| `ResourceNotFound` | 直接 fail，写 `task_logs`，**不重试** |
| 网络超时（30s） | 触发重试链 |
| 5xx | 触发重试链 |
| 其他业务 success=false | 触发重试链 |

---

## 7. 调度器升级

### 7.1 现有 `server/scheduler.js`

继续使用自实现 cron，扩展 2 个 job：

```js
// 每日 02:00 采集所有 (含 GPU/CPU 真实) 产品
schedule('0 2 * * *', async () => {
  const products = ['gpu', 'cpu', /* 其他 mock 产品 */];
  for (const p of products) {
    await collectorService.collect(p, { mode: 'current' });
  }
});

// 每月 1 日 03:00 补跑上月完整数据
schedule('0 3 1 * *', async () => {
  const lastMonth = previousMonth();
  for (const p of ['gpu', 'cpu']) {
    await collectorService.collect(p, { mode: 'current', month: lastMonth });
  }
});
```

### 7.2 与一键采集的互斥

PRD §1.6 已有规定，沿用即可：定时任务跑期间 `globalCollectingFlag = true`，前端按钮置灰。

---

## 8. 验证策略

### 8.1 L0 静态检查

- ESLint 通过
- 适配器接口契约不变（`fetchConsumption` 返回结构兼容）

### 8.2 L1 单元测试

`tests/adapters/gpu.test.js`：

```js
describe('GPU adapter (yunxiao)', () => {
  it('returns mock when YUNXIAO_TOKEN missing', async () => {
    const r = await gpu.fetchConsumption({ month: '2026-04', env: {}, mock: false });
    expect(r.length).toBeGreaterThan(0);
  });

  it('builds correct request body', async () => {
    const spy = jest.spyOn(axios, 'post').mockResolvedValue({ data: { success: true, data: { list: [] } } });
    await gpu.fetchConsumption({
      month: '2026-04',
      env: { YUNXIAO_API_BASE_URL: 'http://x', YUNXIAO_APPKEY: 'a', YUNXIAO_TOKEN: 't' },
      mock: false
    });
    const body = spy.mock.calls[0][1];
    expect(body.startTime).toBe('2026-04-01 00:00:00');
    expect(body.endTime).toBe('2026-04-30 23:59:59');
    expect(body.instanceCategory).toBe('GPU');
    // 行业过滤必须强制注入（PRD §1.1）
    expect(body.industryDept).toEqual(['智慧行业二部']);
    expect(body.salesChannelDept).toEqual(['智慧行业二部']);
  });

  it('respects YUNXIAO_INDUSTRY_DEPT env override', async () => {
    const spy = jest.spyOn(axios, 'post').mockResolvedValue({ data: { success: true, data: { list: [] } } });
    await gpu.fetchConsumption({
      month: '2026-04',
      env: {
        YUNXIAO_API_BASE_URL: 'http://x', YUNXIAO_APPKEY: 'a', YUNXIAO_TOKEN: 't',
        YUNXIAO_INDUSTRY_DEPT: '智慧行业一部,智慧行业二部'
      },
      mock: false
    });
    expect(spy.mock.calls[0][1].industryDept).toEqual(['智慧行业一部', '智慧行业二部']);
  });

  it('throws on Unauthorized', async () => {
    jest.spyOn(axios, 'post').mockResolvedValue({ data: { success: false, code: 'Unauthorized' } });
    await expect(gpu.fetchConsumption({ ... })).rejects.toThrow(/Unauthorized/);
  });

  it('paginates with nextToken', async () => { /* ... */ });
});
```

覆盖率目标 ≥ 75%（dev_standards 要求）。

### 8.3 L2 集成测试

接入沙箱环境（如有）或在受控时段用真实 token 跑一次：

- 单月数据采集 ≤ 30s
- 写库行数与 API 返回 list 长度一致
- `raw_payload` 字段不为空

### 8.4 L4 部署验证（与运营对账）

- 选 1 个月（如 2026-04）的 GPU 总量
- 与运营方提供的线下账单对比
- **偏差 ≤ 5%** 才允许把 GPU 切到默认数据源

---

## 9. 回滚方案

| 场景 | 回滚动作 | 耗时 |
|---|---|---|
| 单次采集失败 | 自动重试 3 次失败 → 跳过该次，下日继续 | 自动 |
| 持续 7 天采集失败 | 改 `.env` `USE_MOCK=true` 重启 | < 1 min |
| 真实数据严重失真 | 同上 + 把 `consumption_monthly.source='yunxiao'` 的当月数据 DELETE | < 5 min |
| 表结构需要回滚 | SQLite 不支持 DROP COLUMN；写 `data:export` 脚本导出后重建表（极端情况） | ~30 min |
