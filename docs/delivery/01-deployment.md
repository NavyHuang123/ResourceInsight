# 部署手册

## 1. 环境要求

- 操作系统：macOS / Linux / Windows 10+
- Node.js ≥ 18.0（推荐 20 LTS）
- npm ≥ 9
- 磁盘空间 ≥ 2 GB（含数据库预留）

## 2. 获取代码

```bash
git clone <repo-url> ResourceInsight
cd ResourceInsight
```

## 3. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`：

- **最简体验**：将 `USE_MOCK=true`，可立即运行（无需任何 API Key）
- **生产接入**：`USE_MOCK=false`，填写所有产品的 API URL / KEY / TOKEN

> ⚠️ 所有密钥**严禁提交到 Git**。`.env` 已在 `.gitignore` 中。

## 4. 安装依赖

```bash
# 根依赖（后端）
npm install

# 前端依赖
cd client && npm install && cd ..
```

## 5. 本地启动（开发模式）

两种方式二选一：

### 方式 A：双进程并行（推荐开发）

```bash
npm run dev
```

- 后端：`http://localhost:3100`
- 前端：`http://localhost:5174`（Vite，自动代理 `/api` 到后端）

### 方式 B：分别启动

```bash
# 终端 1
npm run server

# 终端 2
npm run client
```

## 6. 生产构建 / 启动

```bash
npm run build     # 产出前端到 server/public/
npm start         # 单进程 3100 端口，同时托管前端和 API
```

访问：`http://<host>:3100/`

## 7. Docker 部署（可选）

`Dockerfile` 示例：

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN cd client && npm ci && npm run build
EXPOSE 3100
CMD ["node", "server/index.js"]
```

```bash
docker build -t resource-insight:latest .
docker run -d -p 3100:3100 \
  -v $(pwd)/data:/app/data \
  --env-file .env \
  --name resource-insight \
  resource-insight:latest
```

## 8. 进程管理（生产 Linux）

### 方式 A：systemd

创建 `/etc/systemd/system/resource-insight.service`：

```ini
[Unit]
Description=ResourceInsight
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/resource-insight
EnvironmentFile=/opt/resource-insight/.env
ExecStart=/usr/bin/node server/index.js
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now resource-insight
systemctl status resource-insight
```

### 方式 B：PM2

```bash
npm install -g pm2
pm2 start server/index.js --name resource-insight
pm2 save && pm2 startup
```

## 9. 反向代理（可选）

Nginx 配置示例：

```nginx
server {
  listen 80;
  server_name resource-insight.example.com;

  location / {
    proxy_pass http://127.0.0.1:3100;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
  }
}
```

## 10. 验证部署

```bash
curl http://localhost:3100/api/health
# { "status": "ok", "version": "1.0.0", "dbRows": 0 }

curl http://localhost:3100/api/products
# 返回 7 款产品元数据
```

## 11. 初次数据采集

首次启动后数据库为空，通过前端右上角「一键采集」按钮或：

```bash
curl -X POST http://localhost:3100/api/collect-all \
  -H 'Content-Type: application/json' \
  -d '{"mode":"history","months":13}'
```

## 12. 常见问题

| 症状 | 排查 |
|---|---|
| 启动报 `sqlite_modern_cpp` / native 编译失败 | 确保 Node 版本 ≥ 18；macOS 需装 Xcode CLT；Linux 装 `build-essential` |
| 前端页面空白 | 检查 `server/public/index.html` 是否存在（需先 `npm run build`） |
| `/api/overview/gpu` 返回 500 | 查看 `task_logs` 表或 `./logs/server.log` |
| 采集速度很慢 | 将并发数调整为 3（`services/collectAll.js` 中 `concurrency`），或关闭 daily 采集 |
