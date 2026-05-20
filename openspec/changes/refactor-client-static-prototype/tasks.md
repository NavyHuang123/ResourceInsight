# 任务清单：client/ 静态原型重构

> **配套**：`./proposal.md` + `./design.md`
> **预计总工期**：1.5 个工作日（高强度集中开发）
> **任务粒度**：单任务 ≤ 200 行代码改动

---

## 里程碑总览

| 里程碑 | 任务数 | 工时 | 内容 | 阶段产物 |
|--------|------:|-----:|------|---------|
| **M1 基建** | T1~T4 | 2h | 依赖、主题、mock 框架、ECharts 注册 | mock 系统跑通、主题变量切换 |
| **M2 数据层** | T5~T9 | 3h | 7 个产品 mock 数据 + 多产品卡数据 | 所有 mock 函数返回正确结构 |
| **M3 组件重写** | T10~T15 | 4h | 6 个组件改造 + 1 个新增 | 所有组件能渲染 mock 数据 |
| **M4 集成与打磨** | T16~T20 | 2h | App.vue 整合、响应式、刷新按钮、视觉走查、文档 | 可演示原型 |

---

## M1 基建（2h）

### T1 安装 ECharts 依赖
- **DOD**：
  - `client/package.json` 加入 `echarts ^5.5.0` 和 `vue-echarts ^7.0.3`
  - `npm install` 成功，无 peerDependency 警告
  - `node_modules/echarts/lib/` 存在
- **依赖**：无
- **预计**：10min

### T2 改写 global.css 为亮色主题
- **DOD**：
  - 实现 design.md §5.1 全部 CSS 变量
  - 全站背景从 #0f172a 切到 #F8FAFC
  - 卡片 `--bg-card` 从透明改 #FFFFFF + 阴影
  - 删除暗色专用样式（如 `rgba(255,255,255,0.06)` 类）
- **依赖**：无
- **预计**：30min

### T3 main.js 注册 ECharts 全局组件
- **DOD**：
  - 按 design.md §6.1 按需引入 LineChart + PieChart 等
  - 全局注册 `<VChart>` 组件
  - `vite build` 后 chunk 中 echarts 体积 ≤ 250KB gzipped
- **依赖**：T1
- **预计**：20min

### T4 搭建 mock 框架（mock/index.js + generators.js）
- **DOD**：
  - 创建 `client/src/mock/` 目录
  - `index.js`：路由匹配 + 12 个 handler 占位（先返回 `{}` 即可）
  - `generators.js`：mulberry32、hashSeed、sleep、formatMonth 工具齐全
  - `useApi.js` 引入 mock 分支：`USE_MOCK=true` 走 `mockRequest()`
  - 启动 `npm run dev`，console 不报错（数据空但页面不崩）
- **依赖**：T1
- **预计**：60min

---

## M2 数据层（3h）

### T5 实现 customers.js（50 家虚构客户 fixture）
- **DOD**：
  - 50 个客户名（参考截图风格的虚构企业名）
  - 每客户带 `id`, `name`, `tier`（决定基线消耗量级）
  - 导出函数 `pickCustomers(productId, n)` 按种子返回前 n 个
- **依赖**：T4
- **预计**：30min

### T6 实现 mock/gpu.js（GPU 完整数据）
- **DOD**：
  - 实现 design.md §4.4 全部 9 个导出函数（months, overview, top, trend, monthlyChange, compare, anomaly, customer, spec）
  - `top()` 返回 TOP 10 + otherValue 结构正确
  - `spec()` 返回 11 项卡型（4090D / 4090 / H20 等截图同款）
  - 反复刷新数据稳定不变
- **依赖**：T5
- **预计**：60min

### T7 实现 mock/cpu.js + cbs.js + cos.js
- **DOD**：
  - 复用 gpu.js 的结构，只改基线/单位/规格
  - CBS 单位 PB（小数 2 位）；COS 同 PB
  - CPU 有机型分布（SA9/S5/SA5）；CBS/COS 的 spec() 返回 null
- **依赖**：T6
- **预计**：45min

### T8 实现 mock/trtc.js + tokens.js + bigdata.js
- **DOD**：
  - TRTC 单位"路"；Tokens 单位"B Tokens"；BigData 单位 TB
  - 三者 spec() 全部返回 null
- **依赖**：T6
- **预计**：30min

### T9 实现 multi-product-cards 数据 + products 列表
- **DOD**：
  - `mock/index.js` 中实现 `/products` 返回 7 项（含 hasSpec / source / unit / color）
  - `/multi-product-cards` 返回 4 项（GPU/CPU/CBS/COS）
  - 字段齐全：total / unit / yoy / yoyValue / source / subtext
- **依赖**：T7
- **预计**：15min

---

## M3 组件重写（4h）

### T10 重写 AppHeader.vue（亮色 Tab）
- **DOD**：
  - 7 个 Tab，当前 Tab 用产品色填充 + 圆角；非当前 Tab 灰色
  - 移动端横滚（overflow-x: auto）
  - 右上"刷新数据"按钮保留（mock 模式下：emit 'refresh'，App.vue 内重置 mock 种子）
- **依赖**：T2
- **预计**：30min

### T11 新增 MultiProductCards.vue（4 张多产品卡）
- **DOD**：
  - 接收 `cards: MultiProductCard[]` + `activeId`
  - 当前产品卡左侧 3px 实色边条（产品色）
  - 卡片右上角 source 标签（CRP / 手动）
  - 数值大字号 + 主标题 + 同比小字 + 子文本
  - 点击卡片 emit('select', productId)
  - 响应式：≥1280 4 列，900~1279 2×2，<900 单列
- **依赖**：T2, T9
- **预计**：50min

### T12 重写 TrendChart.vue（ECharts 折线）
- **DOD**：
  - 移除原 SVG 实现
  - ECharts option 按 design.md §3.4
  - 平滑折线 + 数据点 + 最右点标注 + 网格 + tooltip
  - 颜色随 props.color 变化
  - height: 320px 固定，宽度自适应
  - 响应 props.data 变化（watch + chart.setOption）
- **依赖**：T3, T6
- **预计**：60min

### T13 重写 Top10Donut.vue（ECharts 环图）
- **DOD**：
  - 环形 pie + 中心文字（合计数 + 单位）
  - 11 段（10 客户 + 其他灰段）
  - 右侧 11 行排行：序号圆点 + 客户 + 数值 + 占比
  - hover 联动：环图段透明度 + 排行行背景
  - 点击 emit('select-customer')
- **依赖**：T3, T6
- **预计**：60min

### T14 重写 MonthlyChange.vue（三色折线）
- **DOD**：
  - 3 条 line：净增蓝、新增绿、退回橙
  - legend 底部居中可点击切换
  - 最右点 endLabel 显示数值
  - 卡片底部一行摘要 "最新月: 净增 +X · 新增 +Y · 退回 -Z"
- **依赖**：T3, T6
- **预计**：40min

### T15 新增 SpecDonut.vue + 重写 CompareTable.vue
- **DOD（SpecDonut）**：
  - 与 Top10Donut 视觉一致，但接收 SpecData 而非客户数据
  - 中心文字显示总数（如 12,789 卡）
  - 右上角 source 文字（如 "CRP开机 · 2026-05"）
- **DOD（CompareTable）**：
  - 9 列表头 + 3 个月份下拉
  - 增长率正绿负红零灰
  - 除零显示 #DIV/0!
  - 当月列粗体
  - 表格带 hover 行高亮
- **依赖**：T3, T6
- **预计**：80min

---

## M4 集成与打磨（2h）

### T16 重构 App.vue 整体布局
- **DOD**：
  - 顶部：AppHeader（7 Tab）
  - 下方：MultiProductCards（新增）
  - 第二行：OverviewCards（保留 5 张产品内卡）
  - 第三行（grid 2×1）：TrendChart 左 + Top10Donut 右
  - 第四行（grid 2×1）：MonthlyChange 左 + SpecDonut 右（无规格的产品自动隐藏，MonthlyChange 占满）
  - 第五行：CompareTable 全宽
  - 第六行：AnomalyPanel（保留，作为产品内扩展，可在 §11 评审后决定是否隐藏）
  - 删除/注释暗色相关 inline style
- **依赖**：T10, T11, T12, T13, T14, T15
- **预计**：40min

### T17 刷新按钮 mock 行为实现
- **DOD**：
  - AppHeader 触发 refresh → App.vue 调用 `mockReset(seed)`
  - mockReset 改变全局 seed，所有 mock 函数下次调用时返回新数据
  - 视觉：按钮 loading 0.5s 模拟刷新
- **依赖**：T16
- **预计**：20min

### T18 响应式走查 + 视觉对齐截图
- **DOD**：
  - 浏览器宽度 480 / 768 / 900 / 1280 / 1600 各跑一遍
  - 截图存档至 `docs/prototypes/screenshots/`
  - 与原始截图对比：4 张卡布局、TOP10 排行、表格 9 列、三色月度变化 神似
  - 修复发现的样式 bug（≤ 5 个微调）
- **依赖**：T16, T17
- **预计**：30min

### T19 文档：mock README + CHANGELOG
- **DOD**：
  - `client/src/mock/README.md`：说明数据结构、如何加产品、如何换种子
  - 根目录 `CHANGELOG.md` 加一节 "2026-05-13 静态原型重构"
  - 列出本次改动的关键文件清单
- **依赖**：T18
- **预计**：20min

### T20 验收 & 归档
- **DOD**：
  - 关闭 server，npm run dev，逐项核对 proposal §六验收标准
  - Lighthouse 性能跑分截图（目标 ≥ 80）
  - `npm run build` 成功，bundle gzipped ≤ 400KB
  - 移动 `openspec/changes/refactor-client-static-prototype/` → `openspec/archive/2026-05-13-static-prototype/`
- **依赖**：T19
- **预计**：30min

---

## 任务依赖图

```
T1 ──┬── T3 ──┬── T12, T13, T14, T15
     │        │
T2 ──┴── T10  │
              │
T4 ──── T5 ── T6 ──┬── T7 ──┐
                    │        ├── T9
                    └── T8 ──┘
                             │
                             └── T11

T10 + T11 + T12 + T13 + T14 + T15 ── T16 ── T17 ── T18 ── T19 ── T20
```

---

## 验收 checklist（每完成一个任务勾选）

### M1
- [ ] T1 ECharts 安装
- [ ] T2 亮色主题
- [ ] T3 ECharts 注册
- [ ] T4 mock 框架

### M2
- [ ] T5 customers fixture
- [ ] T6 GPU mock
- [ ] T7 CPU/CBS/COS mock
- [ ] T8 TRTC/Tokens/BigData mock
- [ ] T9 multi-product-cards + products

### M3
- [ ] T10 AppHeader
- [ ] T11 MultiProductCards
- [ ] T12 TrendChart
- [ ] T13 Top10Donut
- [ ] T14 MonthlyChange
- [ ] T15 SpecDonut + CompareTable

### M4
- [ ] T16 App.vue 整合
- [ ] T17 刷新按钮
- [ ] T18 响应式走查
- [ ] T19 文档
- [ ] T20 归档

---

## 风险缓解备注

| 风险 | 出现征兆 | 应对 |
|------|---------|------|
| ECharts bundle 超 400KB | `vite build` 报告 | 检查是否误引入了 BarChart/ScatterChart 等 |
| 7 个 Tab 切换有白屏 | 切 Tab 看到瞬间空白 | 用 `<KeepAlive>` 包裹或预渲染 |
| mock 数据"看起来太假" | 客户消耗值都差不多 | 调大 generators 中的 baseline 区间 |
| 视觉与截图差距大 | 评审反馈 | 列出 top 5 偏差，T18 阶段集中修复 |
