# 运维 / 维护指南

## 1. 日常巡检

| 频率 | 项 | 命令 |
|---|---|---|
| 每天 | 健康检查 | `curl localhost:3100/api/health` |
| 每周 | 查看采集日志 | `sqlite3 data/resource_insight.db "SELECT * FROM task_logs ORDER BY id DESC LIMIT 50"` |
| 每周 | 检查磁盘占用 | `du -h data/` |
| 每月 | 检查异常客户历史 | 前端各产品异常面板截图归档 |

## 2. 添加新产品适配器

### 步骤

1. 在 `server/adapters/` 下新建文件 `<product>.js`：

```js
// 示例：server/adapters/vpc.js
module.exports = {
  id: 'vpc',
  name: 'VPC',
  unit: 'Gbps',
  category: 'network',
  color: '#14b8a6',

  async fetchConsumption({ month, env, mock }) {
    if (mock) {
      return generateMock(month)
    }
    const { data } = await axios.get(env.VPC_API_URL, {
      params: { month },
      headers: { Authorization: `Bearer ${env.VPC_API_KEY}` }
    })
    // 归一化：返回 [{customer, value}]
    return data.items.map(it => ({
      customer: normalizeCustomer(it.tenant_name),
      value: it.bandwidth_gbps
    }))
  }
}
```

2. 在 `server/adapters/index.js` 里 require 并加入数组：

```js
module.exports = [
  require('./gpu'),
  require('./cpu'),
  // ...
  require('./vpc')  // ← 新增
]
```

3. 在 `.env.example` 里补充对应变量：

```
VPC_API_URL=
VPC_API_KEY=
```

4. 重启服务后前端 Tab 自动多出一个「VPC」，无需改前端代码。

## 3. 数据库维护

### 3.1 备份

```bash
# 在线备份（推荐）
sqlite3 data/resource_insight.db ".backup data/backup_$(date +%Y%m%d).db"
```

### 3.2 恢复

```bash
systemctl stop resource-insight
cp data/backup_20260511.db data/resource_insight.db
systemctl start resource-insight
```

### 3.3 清理旧数据

```sql
-- 删除 2 年前的月度快照
DELETE FROM consumption_monthly
WHERE month < strftime('%Y-%m', date('now', '-24 months'));

-- 删除 30 天前的日度快照
DELETE FROM consumption_daily
WHERE date < date('now', '-30 days');

VACUUM;
```

### 3.4 重新创建索引（异常时）

```sql
REINDEX consumption_monthly;
```

## 4. 日志

- 应用日志：`./logs/server.log`（按天切分，保留 14 天）
- 采集任务：`task_logs` 表

### 调高日志级别（排查问题）

在 `.env` 加：

```
LOG_LEVEL=debug
```

## 5. 定时任务

默认每天 02:00 全量采集（`COLLECT_CRON=0 2 * * *`）。

### 手动触发：

```bash
curl -X POST http://localhost:3100/api/collect-all \
  -H 'Content-Type: application/json' \
  -d '{"mode":"current"}'
```

### 临时关闭：

```
COLLECT_CRON=disabled   # .env 中
```

## 6. 密钥轮换

当某个产品的 API Key 过期：

1. 编辑 `.env` 中对应字段
2. `systemctl restart resource-insight`（或 `pm2 restart resource-insight`）
3. 观察下一次采集日志是否成功

## 7. 故障处理

### 7.1 单产品采集失败

- 查日志 `task_logs` 表过滤 `product = 'gpu'` 找具体错误
- 常见：API 限流（429）→ 等待或降低并发；Cookie/Token 过期 → 轮换密钥
- 其他产品不受影响，继续正常工作

### 7.2 前端图表空白

1. 打开浏览器 DevTools → Network → 查看 `/api/top/gpu` 是否 200
2. 若返回 `items:[]` → 数据库为空，去采集
3. 若返回 5xx → 查后端日志

### 7.3 服务起不来

```bash
node server/index.js  # 直接前台运行看报错
```

常见原因：
- 端口 3100 被占用：`PORT=3200 npm start`
- SQLite 文件只读：`chmod 644 data/resource_insight.db`
- `.env` 缺失：`cp .env.example .env`

## 8. 性能调优

| 症状 | 建议 |
|---|---|
| 首屏慢 | 检查 `services/cache.js` TTL；降低每次 TOP 查询的 `LIMIT` |
| 采集慢 | 提高 `services/collectAll.js` 并发至 5；对大型产品拆分为多次月度采集 |
| DB 大 | 每季度执行一次 `VACUUM`；2 年以上数据归档 |

## 9. 版本升级

```bash
git pull
npm install
cd client && npm install && npm run build && cd ..
systemctl restart resource-insight
```

升级后第一次访问时如果图表异常，点击刷新按钮即可。
