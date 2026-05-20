# ResourceInsight 项目编码规范（基于 dev_standards 子模块）

> 规范源：`docs/dev_standards/docs/dev_standards/` （AI-SDD 体系，22 篇 + 6 模板）
> 完整索引：`docs/dev_standards/docs/dev_standards/README.md`
> AI 助手在所有任务中必须遵循以下要求；如与本文件冲突，以源规范文件为准。

---

## 0. 技术栈适配（本项目特化）

源规范基线为 **Go + React + Postgres + K8s**；本项目为 **Node.js (Express) + Vue 3 + Vite + better-sqlite3**。
当原文涉及到具体技术名词时，按以下映射理解执行：

| 源规范术语 | 本项目实现 |
|-----------|-----------|
| Go Handler/Service/Repository | `server/routes/` + `server/services/` + `server/database.js` |
| React + Zustand + Axios | Vue 3 SFC + `<script setup>` + composables（`useApi`） |
| Vitest（前端）/ Go testing（后端） | Vitest（前端）/ Node 内置 `node:test` 或 Vitest（后端） |
| Postgres + 迁移脚本 | better-sqlite3（同步），DDL 写在 `server/database.js` 初始化块 |
| Gin/Gateway | Express + 路由层 |

---

## 1. AI-SDD 工作流（强制）

所有非 trivial 改动按 7 阶段执行，产物落到 `openspec/changes/<动作>-<对象>-<描述>/`：

```
提案 proposal → 规格 specs/ → 设计 design → 任务 tasks → 实现 → 验证 → 归档
```

- **快速路径**（Bug / < 200 行）：仅 `proposal.md`（含简要规格与任务清单）。
- 完成后移入 `openspec/archive/YYYY-MM-DD-<功能名>/`，并更新 `CHANGELOG.md`。
- `specs/*.md` 必须使用 `SHALL/MUST` 关键字 + `GIVEN-WHEN-THEN` 场景。
- `design.md` 必须引用至少 1 篇 L1 规范。
- `tasks.md` 每条任务可勾选；单任务变更 ≤ 200 行。

## 2. 代码风格与目录约定

### 后端（`server/`）
- 分层清晰：`adapters/`（数据采集）→ `services/`（聚合/异常/缓存）→ `routes/`（HTTP 入口）。
- 每个 API 必须**输入校验**（参数类型、范围、白名单）+ **统一错误响应**：
  ```js
  { code: 'XXX_ERROR', message: '...', details?: {} }
  ```
- HTTP 状态码语义化：200/400/401/403/404/409/500。
- 路径风格：`kebab-case`，复数资源名，例如 `/api/products`、`/api/top/:product`。
- 时间字段统一输出 UTC ISO；本地化由前端处理。

### 前端（`client/`）
- 组件命名 `PascalCase.vue`；组合式 `<script setup>` 优先。
- 状态：本项目轻量，使用 `ref/reactive` + composables（`useApi`、`useProduct`）；如未来引入复杂状态再上 Pinia。
- API 调用一律走 `composables/useApi.js`，不在组件内直接 `fetch/axios`。
- 样式以 CSS 变量主题化（深色 glassmorphism），断点在 `styles/global.css` 统一定义。
- 路径别名：`@` → `client/src`（已在 `vite.config.js` 配置）。

## 3. 安全基线（P0，无例外）

- **SQL 100% 参数化**：使用 `db.prepare(...).run(?, ?)`，禁止字符串拼接 SQL。
- **排序/筛选字段必须白名单校验**：拒绝把用户输入直接拼到 `ORDER BY`。
- **密钥/Token 不入库**：通过 `.env` 注入；`.env` 已在 `.gitignore` 中。
- **日志脱敏**：cookie/token/key 不得 console.log，必要时脱敏为 `***`。
- **客户名归一化**：入库前 `trim` + 长度截断（`server/adapters/_common.js#normalizeCustomer`）。
- **CORS** 仅放开必要 origin（生产环境收敛白名单）。
- **响应头**：生产环境补 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`。

## 4. 数据层规范

- 表必备字段：主键 + `created_at` + `updated_at`（DEFAULT CURRENT_TIMESTAMP）。
- 联合唯一约束 + UPSERT：`ON CONFLICT(...) DO UPDATE`，本项目 `consumption_monthly(product, month, customer)` 已遵循。
- 批量写入用事务（`db.transaction(rows => ...)`）。
- 禁止 N+1：聚合用一次 SQL 完成；本项目 TOP-N 经 `server/services/aggregator.js` 在 SQL/JS 层一次性算出。
- 索引：高频过滤 + 排序字段必须加索引；删除/更新场景的 WHERE 列也要覆盖。

## 5. 验证门禁（5 层）

| 层 | 内容 | 触发 |
|----|------|------|
| L0 | Lint + Format（ESLint + Prettier 或等价） | 每次 push |
| L1 | 单元测试 + 覆盖率 ≥ 75% | 每次 PR |
| L2 | 集成测试（API 端到端） | 合入主干 |
| L3 | E2E + 安全测试 | 发版前 |
| L4 | 部署验证（健康检查 + 冒烟） | 每次部署 |

- 推送前**本地必须**先跑 lint + 单元测试。
- 新代码必须有测试覆盖；新增 API 必须有接口测试。

## 6. 单元测试规范（FIRST + AAA）

- **FIRST**：Fast / Independent / Repeatable / Self-validating / Timely。
- **AAA**：Arrange — Act — Assert。
- 命名描述被测行为：`describe('aggregator')` + `it('returns top N customers with "其他" bucket when total > N')`。
- Table-Driven 测试覆盖边界（空数组、N=0、所有客户值相同、含 NaN/Infinity）。
- Mock 只 mock 外部边界（HTTP、文件、时钟），不要 mock 被测对象内部。
- 一个 it 只验证一个场景。

## 7. 代码审查（AI 生成代码必查）

每次 AI 产出代码后自检：

- [ ] **Import 验证**：所有 import 真实存在，无幻觉模块。
- [ ] **类型匹配**：函数签名、参数顺序与调用一致。
- [ ] **错误处理**：异步路径有 `try/catch`，错误回传 `next(err)` 或返回标准错误体。
- [ ] **资源释放**：流/连接/定时器在 finally 或 unmount 时释放。
- [ ] **并发安全**：共享变量无竞态；缓存淘汰一致。
- [ ] **边界**：null / undefined / [] / 0 / 大整数 / 长字符串均覆盖。

严重等级：**Blocker**（注入/越权/崩溃/数据损坏）→ **Major** → **Minor** → **Suggestion**。
Blocker 必须修复后才能合入。

## 8. CI/CD 与发布

- 分支：`main`（受保护）/ `develop` / `feature/*` / `hotfix/*`。
- 每次提交跑：`lint` → `test` → `build`；任一失败阻断。
- 镜像/产物 tag 跟 git commit hash 绑定；可回滚。
- 部署后执行健康检查 `/api/health`、关键 API 冒烟。

## 9. 变更记录

- `CHANGELOG.md` 每次合入主干必须更新（Keep a Changelog 格式）。
- 归档目录 `openspec/archive/` 保留完整 7 阶段产物。

---

## 角色快速入口（按需打开源文件深读）

| 当前任务 | 必读规范文件（在 `docs/dev_standards/docs/dev_standards/` 下） |
|---------|-----------|
| 接入新云产品 adapter | `architecture/AI开发架构规范.md` §4 + `backend/API设计规范.md` |
| 写新 API 路由 | `backend/API设计规范.md` + `devops/安全开发规范.md` §5 |
| 改前端组件/页面 | `frontend/前端架构规范.md` §3-§6 |
| 写测试 | `quality/test/测试规范体系总览.md` + `01-单元测试规范.md` |
| 调性能/缓存 | `backend/性能优化规范.md` §2-§4 |
| 部署/上线 | `devops/CICD流水线规范.md` + `devops/运维平台规范.md` |
| 数据库表/索引 | `backend/数据层设计规范.md` |

---

## AI 起手式（每次新会话开头建议注入）

> 本项目遵循 `docs/dev_standards/` 中的 AI-SDD 规范体系。
> 当前任务相关规范：[列出 1-3 篇]。
> 按 AI-SDD 工作流执行，先输出 `openspec/changes/<功能名>/proposal.md`。
