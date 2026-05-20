# 数据库设计

> 引擎：SQLite 3（通过 `better-sqlite3`）
> 字符集：UTF-8
> 文件：`./data/resource_insight.db`

## 1. ER 图（文字描述）

```
products (id, name, unit, category, color)
    │
    │ 1 : N
    ▼
consumption_monthly (product, month, customer, value)   ← 月度快照
consumption_daily   (product, date,  customer, value)   ← 日度快照（可选）
task_logs           (id, task_type, product, level, message, created_at)
```

## 2. 表结构

### 2.1 `products`

存放产品元数据（启动时从适配器注册表自动 upsert）。

```sql
CREATE TABLE IF NOT EXISTS products (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  unit       TEXT NOT NULL,
  category   TEXT NOT NULL,
  color      TEXT,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 2.2 `consumption_monthly`（核心表）

```sql
CREATE TABLE IF NOT EXISTS consumption_monthly (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product    TEXT NOT NULL,              -- 对应 products.id
  month      TEXT NOT NULL,              -- YYYY-MM
  customer   TEXT NOT NULL,              -- 归一化后的客户名
  value      REAL NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(product, month, customer)
);

CREATE INDEX IF NOT EXISTS idx_cm_product_month  ON consumption_monthly(product, month);
CREATE INDEX IF NOT EXISTS idx_cm_product_cust   ON consumption_monthly(product, customer);
```

**Upsert SQL：**

```sql
INSERT INTO consumption_monthly(product, month, customer, value)
VALUES (?, ?, ?, ?)
ON CONFLICT(product, month, customer) DO UPDATE SET
  value = excluded.value,
  updated_at = CURRENT_TIMESTAMP;
```

### 2.3 `consumption_daily`（可选）

日度快照，仅 GPU/CPU 等实时产品需要。

```sql
CREATE TABLE IF NOT EXISTS consumption_daily (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product    TEXT NOT NULL,
  date       TEXT NOT NULL,              -- YYYY-MM-DD
  customer   TEXT NOT NULL,
  value      REAL NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(product, date, customer)
);

CREATE INDEX IF NOT EXISTS idx_cd_product_date ON consumption_daily(product, date);
```

### 2.4 `task_logs`

```sql
CREATE TABLE IF NOT EXISTS task_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_type  TEXT NOT NULL,              -- collect / collect-all / api-error
  product    TEXT,
  level      TEXT DEFAULT 'info',        -- info / warn / error
  message    TEXT,
  detail     TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tl_created ON task_logs(created_at DESC);
```

## 3. 常用查询

### 3.1 获取某产品某月 TOP N 客户

```sql
SELECT customer, value
FROM consumption_monthly
WHERE product = ? AND month = ?
ORDER BY value DESC
LIMIT ?;
```

### 3.2 获取 12 个月总量趋势

```sql
SELECT month, SUM(value) AS total
FROM consumption_monthly
WHERE product = ?
GROUP BY month
ORDER BY month DESC
LIMIT 12;
```

### 3.3 某客户最近 6 个月的数据（用于异常检测）

```sql
SELECT month, value
FROM consumption_monthly
WHERE product = ? AND customer = ?
ORDER BY month DESC
LIMIT 6;
```

## 4. 数据规模与增长

| 项目 | 估算 |
|---|---|
| 单产品每月客户数 | 1 万 ~ 10 万 |
| 单行记录大小 | ≈ 80 字节 |
| 7 产品 × 13 月 × 10 万 = 910 万行 | ≈ 730 MB |
| SQLite 单文件上限 | 281 TB（远超用量） |

建议每年归档一次：将超过 24 个月的数据导出为 JSON 存档，释放主表。

## 5. 安全约束

- 所有写入使用参数化 prepared statement（`db.prepare(sql).run(params)`）
- 客户名写库前做 `TRIM + LENGTH ≤ 64` 校验，超过 64 字符截断
- `product` 字段只接受 `products` 表中已存在的值（外键一致性由应用层保证）

## 6. P1 阶段字段扩展（GPU/CPU 真实数据接入）

P1 阶段对 `consumption_monthly` 增加 6 个**全部可选**字段，不影响存量数据与现有 SQL：

| 字段 | 类型 | 说明 |
|---|---|---|
| `app_id` | TEXT | 云霄返回的客户 APPID（稳定主键） |
| `uin` | TEXT | 云霄返回的 UIN |
| `instance_family` | TEXT | 机型族（用于客户下钻抽屉的机型分布） |
| `region` | TEXT | 客户主要使用地域 |
| `source` | TEXT | 数据来源：`mock` / `yunxiao` / `manual`，默认 `mock` |
| `raw_payload` | TEXT | 原始 API 响应 JSON，首月接入时强烈建议保留 |

迁移脚本（idempotent，启动时自动运行）：

```sql
ALTER TABLE consumption_monthly ADD COLUMN app_id          TEXT;
ALTER TABLE consumption_monthly ADD COLUMN uin             TEXT;
ALTER TABLE consumption_monthly ADD COLUMN instance_family TEXT;
ALTER TABLE consumption_monthly ADD COLUMN region          TEXT;
ALTER TABLE consumption_monthly ADD COLUMN source          TEXT DEFAULT 'mock';
ALTER TABLE consumption_monthly ADD COLUMN raw_payload     TEXT;

CREATE INDEX IF NOT EXISTS idx_cm_appid  ON consumption_monthly(product, app_id);
CREATE INDEX IF NOT EXISTS idx_cm_source ON consumption_monthly(source);
```

详细方案见 `openspec/changes/integrate-yunxiao-data-source/design.md` §5。
