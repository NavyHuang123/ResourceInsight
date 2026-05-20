# API 接口设计

所有接口以 `/api` 为前缀，Content-Type `application/json`。

## 0. 响应格式

### 成功

```json
{ "ok": true, "data": <payload> }
```

### 失败

```json
{ "ok": false, "error": "描述", "code": "ERROR_CODE" }
```

HTTP 状态码：`2xx` 成功；`4xx` 参数错误；`5xx` 服务端异常。

**错误码清单**：

| Code | HTTP | 含义 |
|---|---|---|
| `UNKNOWN_PRODUCT` | 400 | 不在白名单的产品 ID |
| `INVALID_MONTH` | 400 | 月份格式不符 `YYYY-MM` |
| `INVALID_LIMIT` | 400 | limit/n 不在合法范围内 |
| `INVALID_CUSTOMER` | 400 | 客户名缺失或超长 |
| `INVALID_MONTHS` | 400 | months 参数格式错误 |
| `INVALID_MODE` | 400 | mode 不在 `current/history/daily` 枚举内 |
| `COLLECT_BUSY` | 409 | 同产品采集正在进行中（互斥锁） |

---

## 1. 健康检查

### GET `/api/health`

```json
{
  "ok": true,
  "ts": "2026-05-16T02:00:00.000Z",
  "productsCount": 7,
  "rows": 12340,
  "mock": true
}
```

> 注意：health 端点不使用 `{ok, data}` 壳，直接返回扁平对象。

---

## 2. 产品元信息

### GET `/api/products`

```json
{
  "ok": true,
  "data": [
    { "id": "gpu",     "name": "GPU",     "unit": "卡",     "category": "compute", "color": "#8b5cf6" },
    { "id": "cpu",     "name": "CPU",     "unit": "核",     "category": "compute", "color": "#3b82f6" },
    { "id": "cos",     "name": "COS",     "unit": "PB",     "category": "storage", "color": "#f59e0b" },
    { "id": "cbs",     "name": "CBS",     "unit": "PB",     "category": "storage", "color": "#10b981" },
    { "id": "trtc",    "name": "TRTC",    "unit": "万分钟", "category": "media",   "color": "#ec4899" },
    { "id": "tokens",  "name": "Tokens",  "unit": "亿",     "category": "ai",      "color": "#06b6d4" },
    { "id": "bigdata", "name": "大数据",  "unit": "CU·H",   "category": "bigdata", "color": "#6366f1" }
  ]
}
```

---

## 3. 月份列表

### GET `/api/months/:product`

```json
{
  "ok": true,
  "data": ["2025-06", "2025-07", "...", "2026-05"]
}
```

---

## 4. 总览（某产品某月）

### GET `/api/overview/:product`

query：`month=YYYY-MM`（可选，默认最新月）

```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "name": "GPU",
    "unit": "卡",
    "color": "#8b5cf6",
    "month": "2026-05",
    "total": 12345,
    "customers": 87,
    "mom": 4.5,
    "yoy": 38.2,
    "topShare": 65.3,
    "topN": [
      { "rank": 1, "customer": "客户A", "value": 3200, "ratio": 25.9 },
      { "rank": 2, "customer": "客户B", "value": 2100, "ratio": 17.0 }
    ],
    "otherValue": 4500
  }
}
```

无数据时：
```json
{
  "ok": true,
  "data": {
    "product": "gpu", "name": "GPU", "unit": "卡",
    "month": null, "total": 0, "customers": 0,
    "mom": null, "yoy": null, "topShare": 0
  }
}
```

---

## 5. TOP-N 客户（单月）

### GET `/api/top/:product`

query：
- `month=YYYY-MM`（默认最新）
- `n=10`（默认 10，范围 1~50）

```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "month": "2026-05",
    "unit": "卡",
    "color": "#8b5cf6",
    "total": 12345,
    "customersCount": 87,
    "otherValue": 4500,
    "top": [
      { "rank": 1, "customer": "客户A", "value": 3200, "ratio": 25.9 },
      { "rank": 2, "customer": "客户B", "value": 2100, "ratio": 17.0 }
    ]
  }
}
```

无数据时：
```json
{
  "ok": true,
  "data": { "month": null, "top": [], "otherValue": 0, "total": 0, "customersCount": 0 }
}
```

---

## 6. 消耗趋势（所有月的 TOP-N 客户 + 其他）

### GET `/api/trend/:product`

query：`n=10`（TOP-N 数量，范围 1~20，默认 10）

```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "unit": "卡",
    "color": "#8b5cf6",
    "months": ["2025-06", "2025-07", "...", "2026-05"],
    "totals": [9800, 10100, 12345],
    "series": [
      { "customer": "客户A", "values": [2800, 3000, 3200] },
      { "customer": "客户B", "values": [2000, 2050, 2100] },
      { "customer": "其他",  "values": [5000, 5050, 7045] }
    ]
  }
}
```

无数据时：
```json
{ "ok": true, "data": { "months": [], "totals": [], "series": [] } }
```

---

## 7. 月度变化（环比 / 同比）

### GET `/api/monthly-change/:product`

```json
{
  "ok": true,
  "data": [
    {
      "month": "2025-06",
      "total": 9800,
      "mom": 3.2,
      "yoy": null
    },
    {
      "month": "2026-05",
      "total": 12345,
      "mom": 4.5,
      "yoy": 25.9
    }
  ]
}
```

---

## 8. 对比矩阵（多月 TOP-N 客户对比）

### GET `/api/compare/:product`

query：
- `months=2025-05,2026-04,2026-05`（逗号分隔，默认最近 3 个月）
- `n=10`（TOP-N 数量，范围 1~20，默认 10）

```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "unit": "卡",
    "months": ["2025-05", "2026-04", "2026-05"],
    "totals": [10000, 11800, 12345],
    "matrix": [
      { "customer": "客户A", "values": [2800, 3100, 3200] },
      { "customer": "客户B", "values": [2000, 2050, 2100] },
      { "customer": "[其他]", "values": [5200, 6650, 7045] }
    ]
  }
}
```

---

## 9. 异常检测

### GET `/api/anomaly/:product`

query：
- `month=YYYY-MM`（默认最新月）
- `n=20`（检测客户数，范围 5~50，默认 20）

```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "month": "2026-05",
    "unit": "卡",
    "items": [
      {
        "customer": "客户X",
        "value": 2400,
        "mean": 800,
        "std": 220,
        "z": 7.27,
        "level": "critical",
        "anomaly": true
      },
      {
        "customer": "客户Y",
        "value": 1200,
        "mean": 1000,
        "std": 150,
        "z": 1.33,
        "level": "normal",
        "anomaly": false
      }
    ]
  }
}
```

---

## 10. 客户历史（下钻图）

### GET `/api/customer/:product`

query：`customer=客户名`（必填，URL 编码）

```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "unit": "卡",
    "customer": "客户A",
    "months": ["2025-06", "2025-07", "...", "2026-05"],
    "values": [2800, 2900, 3000, 3200]
  }
}
```

---

## 11. CSV 导出

### GET `/api/export/:product`

返回 CSV 文件下载（`Content-Type: text/csv; charset=utf-8`）。

格式：
```csv
month,customer,value,unit
2026-05,"客户A",3200,卡
2026-05,"客户B",2100,卡
```

---

## 12. 数据采集（单产品）

### POST `/api/collect/:product`

query / body：`month=YYYY-MM`（可选）

```json
{
  "ok": true,
  "data": {
    "product": "gpu",
    "month": "2026-05",
    "records": 87,
    "source": "mock",
    "durationMs": 2310
  }
}
```

**409 互斥锁冲突**：
```json
{ "ok": false, "error": "gpu 正在采集中", "code": "COLLECT_BUSY" }
```

---

## 13. 一键采集（全部产品）

### POST `/api/collect-all`

query / body：`month=YYYY-MM`（可选）

```json
{
  "ok": true,
  "data": [
    { "product": "gpu", "ok": true,  "records": 87, "durationMs": 1200 },
    { "product": "cos", "ok": false, "error": "timeout" }
  ]
}
```

---

## 14. 任务日志

### GET `/api/logs`

query：`limit=100`（默认 100，范围 1~500）

```json
{
  "ok": true,
  "data": [
    {
      "id": 1,
      "product": "gpu",
      "month": "2026-05",
      "status": "ok",
      "records": 87,
      "source": "mock",
      "durationMs": 2310,
      "error": null,
      "createdAt": "2026-05-16T02:00:00.000Z"
    }
  ]
}
```
