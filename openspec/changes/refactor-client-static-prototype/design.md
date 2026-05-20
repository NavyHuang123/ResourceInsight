# 设计：client/ 静态原型重构技术方案

> **配套**：`./proposal.md`
> **范围**：仅前端 client/，不涉及 server/

---

## §0 关键决策锁定

| # | 决策点 | 选择 | 理由 |
|---|--------|------|------|
| D1 | Mock 切换机制 | `import.meta.env.VITE_USE_MOCK`（默认 `true`） | 与 Vite 原生集成、无需额外库 |
| D2 | Mock 注入位置 | `useApi.js` 内部分支，**不改 App.vue** | 业务组件无感知，未来切真后端零改动 |
| D3 | 图表库 | ECharts 5（按需引入） | 已确认；体积优化通过 tree-shaking |
| D4 | 主题切换 | **不做**，亮色单主题 | 原型阶段简化 |
| D5 | 路由 | **不引入** Vue Router | Tab 切换用响应式状态足够 |
| D6 | Mock 数据生成 | 确定性伪随机（mulberry32 + 产品名 hash 种子） | 刷新页面数据稳定，便于截图对比 |
| D7 | 4 张多产品卡 vs 5 张产品内卡 | **两层并存** | 截图新增 + 现有保留，最小破坏 |
| D8 | 卡型分布 | 仅 GPU/CPU 显示 SpecDonut；CBS/COS/TRTC/Tokens/BigData 隐藏该卡 | 业务语义不同 |
| D9 | 表格除零显示 | 字符串 `#DIV/0!` | 对齐截图 |
| D10 | ECharts 引入方式 | `vue-echarts` + `echarts/core` 按需 | 标准做法，文档全 |

---

## §1 目录结构（增量）

```
client/
├── package.json                          # +echarts +vue-echarts
└── src/
    ├── App.vue                           # 大改：亮色 + 新增多产品卡区块
    ├── main.js                           # 小改：注册 ECharts 全局组件
    ├── styles/
    │   └── global.css                    # 大改：亮色 CSS 变量
    ├── composables/
    │   ├── useApi.js                     # 中改：mock 分支
    │   └── format.js                     # 不改
    ├── mock/                             # 新增目录
    │   ├── index.js                      # mock 路由器：根据 path 返回数据
    │   ├── generators.js                 # 数据生成工具（mulberry32 等）
    │   ├── customers.js                  # 50 家客户 fixture
    │   ├── gpu.js
    │   ├── cpu.js
    │   ├── cbs.js
    │   ├── cos.js
    │   ├── trtc.js
    │   ├── tokens.js
    │   ├── bigdata.js
    │   └── README.md                     # mock 数据使用说明
    └── components/
        ├── AppHeader.vue                 # 中改：Tab 视觉
        ├── MultiProductCards.vue         # 新增：4 张多产品卡
        ├── OverviewCards.vue             # 保留：5 张产品内卡
        ├── StatCard.vue                  # 中改：加 variant prop
        ├── TrendChart.vue                # 重写：ECharts
        ├── Top10Donut.vue                # 重写：ECharts
        ├── MonthlyChange.vue             # 重写：三色折线 ECharts
        ├── SpecDonut.vue                 # 新增：卡型/机型分布
        ├── CompareTable.vue              # 重写：9 列 + 月份下拉
        ├── AnomalyPanel.vue              # 不改（提案 §八.1 待决议）
        ├── CustomerDrawer.vue            # 小改：主题色
        └── MonthPicker.vue               # 不改
```

---

## §2 数据契约（前端内部）

### 2.1 产品定义（products）

```ts
type Product = {
  id: 'gpu' | 'cpu' | 'cbs' | 'cos' | 'trtc' | 'tokens' | 'bigdata';
  name: string;          // 'GPU' | 'CPU' | ...
  unit: string;          // '卡' | '核' | 'PB' | '路' | 'B Tokens' | 'TB'
  color: string;         // 主色 hex
  source: 'CRP' | '手动'; // 数据来源标签
  hasSpec: boolean;      // 是否显示 SpecDonut
};

// 7 项确定值见 mock/index.js
```

### 2.2 多产品总览卡（MultiProductCards 数据）

```ts
type MultiProductCard = {
  productId: string;
  total: number;          // 12789.28
  unit: string;           // '卡'
  yoy?: number;           // 同比 % (可选)
  yoyValue?: number;      // 同比绝对值 (可选)
  source: 'CRP' | '手动';
  subtext?: string;       // '预扣 15,916 核 · 14客户' 之类
};

// 顺序固定：[gpu, cpu, cbs, cos]（仅展示前 4 个产品）
```

### 2.3 趋势数据（TrendChart）

```ts
type TrendData = {
  months: string[];       // ['2025-04', ..., '2026-05']  共 14 个
  values: number[];       // 每月主指标
  unit: string;
};
```

### 2.4 TOP 10 数据（Top10Donut）

```ts
type Top10Data = {
  month: string;          // '2026-05'
  total: number;          // 14395
  unit: string;
  top: Array<{
    rank: number;
    customer: string;
    value: number;
    ratio: number;        // 56.7
  }>;
  otherValue: number;     // 第 11 名~50 名合计
};
```

### 2.5 月度变化（MonthlyChange）

```ts
type MonthlyChangeData = {
  months: string[];       // 12 个月
  net: number[];          // 净增
  added: number[];        // 新增
  removed: number[];      // 退回（负值表示）
  latest: { net: number; added: number; removed: number; month: string };
};
```

### 2.6 规格分布（SpecDonut）

```ts
type SpecData = {
  month: string;          // '2026-05'
  total: number;          // 12789
  unit: string;
  source: 'CRP开机' | string;
  items: Array<{
    rank: number;
    spec: string;         // '4090D' / '4090' / 'H20' ...
    value: number;
    ratio: number;
  }>;
};
```

### 2.7 资源分析大表（CompareTable）

```ts
type CompareData = {
  yoyMonth: string;       // '2025-05'
  momMonth: string;       // '2026-04'
  curMonth: string;       // '2026-05'
  unit: string;
  rows: Array<{
    rank: number;
    customer: string;
    yoyValue: number;     // 6762
    momValue: number;     // 6664
    curValue: number;     // 7412
    yoyDelta: number;     // +650
    yoyRate: number | null; // 9.61 (null 表示 #DIV/0!)
    momDelta: number;     // +748
    momRate: number | null; // 11.22
  }>;
  availableMonths: string[]; // 用于下拉
};
```

---

## §3 组件契约

### 3.1 AppHeader

```vue
Props:
  - products: Product[]
  - active: string         // productId
  - loading: boolean
Emits:
  - select(productId)
  - refresh()              // mock 模式下：重新生成数据
```

### 3.2 MultiProductCards（新增）

```vue
Props:
  - cards: MultiProductCard[]   // 长度固定 4
  - activeId: string
  - loading: boolean
Emits:
  - select(productId)           // 点击卡片切换 Tab
```

视觉：4 列 grid；当前 productId 卡片左侧 3px 边条用产品主色，其他卡片边条 #E2E8F0 灰。

### 3.3 StatCard（变体扩展）

```vue
Props:
  - variant: 'multi-product' | 'overview'   // 默认 'overview'
  - icon?: string
  - label: string
  - value: string | number
  - suffix?: string
  - sourceLabel?: string                    // 'CRP' | '手动'（仅 multi-product 用）
  - subtext?: string                        // '同比↑3,995卡 (38.4%)'
  - accent: string                          // 边条/数值色
  - active?: boolean                        // multi-product 时是否高亮
  - loading: boolean
```

### 3.4 TrendChart（ECharts 重写）

```vue
Props:
  - data: TrendData | null
  - color: string                  // 主色
  - loading: boolean
Emits:
  - select-month(month)            // 点击数据点
```

ECharts option 关键项：
- `xAxis.type = 'category'`，`data = months`
- `yAxis.type = 'value'`，`splitLine.lineStyle.color = '#F1F5F9'`
- `series[0].type = 'line'`，`smooth = true`，`lineStyle.color = props.color`，`itemStyle.color = props.color`，`symbol = 'circle'`，`symbolSize = 6`
- 最右数据点 `label.show = true`（用 `markPoint` 或 `series.label` formatter）
- `tooltip.trigger = 'axis'`
- `grid.left = 48, right = 24, top = 16, bottom = 28`

### 3.5 Top10Donut（ECharts 重写）

```vue
Props:
  - data: Top10Data | null
  - color: string
  - loading: boolean
Emits:
  - select-customer(customer)
```

ECharts option：
- `series[0].type = 'pie'`，`radius = ['62%', '88%']`
- `data` = TOP10 + 其他（共 11 项）
- `label.show = false`（标签由右侧 list 承担）
- `emphasis.scale = false`（hover 时改用 itemStyle.opacity）
- 中心标题用 `graphic.elements` 或 `title.subtext` 实现

### 3.6 MonthlyChange（ECharts 重写）

```vue
Props:
  - data: MonthlyChangeData | null
  - loading: boolean
Emits: 无
```

ECharts option：
- 3 条 line：净增 #3B82F6 蓝、新增 #10B981 绿、退回 #F59E0B 橙
- `legend.show = true`，底部居中
- 最右数据点用 `series.endLabel` 标注（ECharts 5.2+）
- 卡片底部摘要文字独立渲染（非 ECharts 内）

### 3.7 SpecDonut（新增）

```vue
Props:
  - data: SpecData | null
  - color: string
  - loading: boolean
  - title: string                  // '卡型分布' | '机型分布'
```

视觉：左环图 + 右 11 行排行（与 Top10Donut 类似但不可点击客户）。

### 3.8 CompareTable（重写）

```vue
Props:
  - data: CompareData | null
  - loading: boolean
Emits:
  - change-months({ yoyMonth, momMonth, curMonth })
```

3 个下拉用原生 `<select>` 即可，列表来自 `data.availableMonths`。

---

## §4 Mock 数据策略

### 4.1 useApi.js 改造

```js
const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'; // 默认 true

async function request(path, options = {}) {
  if (USE_MOCK) {
    const { mockRequest } = await import('../mock/index.js');
    return mockRequest(path, options); // 返回 Promise<data>，不再走 fetch
  }
  // 原 fetch 逻辑保留
}
```

### 4.2 mock/index.js 路由

```js
import * as gpu from './gpu.js';
// ... 其余产品

const handlers = {
  '/products': () => products,
  '/months/:product': (p) => modules[p.product].months,
  '/overview/:product': (p, q) => modules[p.product].overview(q.month),
  '/top/:product': (p, q) => modules[p.product].top(q.month, q.n),
  // ... 与 useApi 中所有方法一一对应
  // 新增：
  '/multi-product-cards': () => buildMultiProductCards(),
  '/spec/:product': (p, q) => modules[p.product].spec(q.month),
};

export async function mockRequest(path, options) {
  // 200ms 延迟模拟真实请求
  await sleep(120 + Math.random() * 80);
  const { handler, params, query } = match(path);
  return handler(params, query);
}
```

### 4.3 generators.js（核心工具）

```js
// 确定性伪随机
export function mulberry32(seed) { ... }

export function hashSeed(str) { ... }

// 生成单产品 14 个月 × 50 客户消耗矩阵
export function genMatrix({ productId, customers, months, baseRange }) {
  const rng = mulberry32(hashSeed(productId));
  // 每客户有"基线 + 月波动 + 偶发突变"
  return matrix; // [customer][month] = value
}

export function genSpec(productId, total) { ... }
export function genMonthlyChange(months) { ... }
```

### 4.4 7 产品 mock 文件统一接口

```js
// mock/gpu.js 等都导出
export const months = [...];           // 14 个月，从 2025-04 到 2026-05
export function overview(month) { ... }
export function top(month, n) { ... }
export function trend(n) { ... }
export function monthlyChange() { ... }
export function compare(months, n) { ... }
export function anomaly(month, n) { ... }
export function customer(name) { ... }
export function spec(month) { ... }    // 新增
```

---

## §5 视觉系统（亮色主题）

### 5.1 CSS 变量（global.css 改写）

```css
:root {
  /* 背景层 */
  --bg-page: #F8FAFC;
  --bg-card: #FFFFFF;
  --bg-card-hover: #F1F5F9;

  /* 边框 */
  --border: #E2E8F0;
  --border-strong: #CBD5E1;

  /* 文字 */
  --text-0: #0F172A;       /* 大数值 */
  --text-1: #1E293B;       /* 主标题 */
  --text-2: #475569;       /* 次要 */
  --text-3: #94A3B8;       /* 辅助/灰 */

  /* 状态色 */
  --color-up: #10B981;
  --color-down: #EF4444;
  --color-flat: #94A3B8;

  /* 主色（默认蓝） */
  --primary: #3B82F6;

  /* 阴影 */
  --shadow-sm: 0 1px 3px rgba(15, 23, 42, 0.06);
  --shadow-md: 0 4px 12px rgba(15, 23, 42, 0.08);

  /* 圆角 */
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;

  /* 数字字体 */
  --font-num: 'SF Pro Display', 'DIN Alternate', 'Helvetica Neue', sans-serif;
}
```

### 5.2 产品配色

| 产品 | 主色 | 浅背景 |
|------|------|--------|
| GPU | #7C3AED | #F3EEFE |
| CPU | #3B82F6 | #EFF6FF |
| CBS | #10B981 | #ECFDF5 |
| COS | #F59E0B | #FFFBEB |
| TRTC | #EC4899 | #FDF2F8 |
| Tokens | #06B6D4 | #ECFEFF |
| BigData | #6366F1 | #EEF2FF |

---

## §6 ECharts 集成方案

### 6.1 按需引入

```js
// main.js
import { use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { LineChart, PieChart } from 'echarts/charts';
import {
  TitleComponent, TooltipComponent, LegendComponent,
  GridComponent, MarkPointComponent, GraphicComponent
} from 'echarts/components';
import VChart from 'vue-echarts';

use([CanvasRenderer, LineChart, PieChart,
     TitleComponent, TooltipComponent, LegendComponent,
     GridComponent, MarkPointComponent, GraphicComponent]);

app.component('VChart', VChart);
```

预计 gzip 后约 200KB（只引 line + pie + 必要组件）。

### 6.2 全局 ECharts 主题

通过传入 `theme` 字符串太重，本次直接每个图表传 inline option，主色用 props.color 覆盖。

---

## §7 性能预算

| 指标 | 目标 | 实测来源 |
|------|------|---------|
| Bundle gzipped | ≤ 400KB | `vite build` 报告 |
| 首屏 LCP | ≤ 1.5s | Lighthouse |
| Tab 切换响应 | ≤ 200ms | 手测 |
| 4 个图表同时渲染 | ≤ 800ms | DevTools Performance |

---

## §8 P0 安全约束

| # | 约束 | 落地方式 |
|---|------|---------|
| S1 | 无硬编码密钥 | 全前端，无密钥相关需求 |
| S2 | mock 数据中**禁止真实客户信息** | 客户名采用现实可见的虚构混合（参考截图同款，不含敏感个人信息） |
| S3 | XSS 防护 | 所有用户文本走 Vue 模板默认转义；不用 `v-html` |
| S4 | 依赖安全 | echarts、vue-echarts 锁定明确版本号 |
| S5 | env 文件不入库 | `.env.local` 加 .gitignore（VITE_USE_MOCK 默认 true 写入 .env.example） |

---

## §9 测试策略

原型阶段不强制测试覆盖（已在 proposal §九声明），但必须人工验收：

- ✅ 每个 Tab 切换检查 7 区块数据变化
- ✅ 浏览器宽度 480 / 900 / 1280 / 1600 各截图存档
- ✅ Lighthouse 跑分截图
- ✅ Console 无 error / warning（除已知 ECharts 提示）

---

## §10 已知偏差锁定

| 项目 | 截图风格 | 本设计 | 偏差原因 |
|------|---------|--------|---------|
| 总览卡数 | 4 张 | 4 张多产品 + 5 张产品内 | 保留现有功能不破坏 |
| TOP10 列表 | 11 行（10 + 其他） | 11 行 ✅ | 对齐 |
| 折线图风格 | 平滑紫色单线 | 平滑主色单线（产品色） | 适配多产品 |
| 月度变化 | 3 折线 | 3 折线 ✅ | 对齐 |
| 卡型分布 | GPU 11 项 | GPU 11 项 ✅；CPU 替换为机型；其他产品隐藏 | 业务语义 |
| 资源分析表 | 9 列 | 9 列 ✅ | 对齐 |
| 主题切换灯泡 | 浮在左下 | 保留占位但无功能 | 原型阶段简化 |

---

## §11 待评审决议（与 proposal §八 联动）

| # | 问题 | 我方建议 |
|---|------|---------|
| Q1 | AnomalyPanel 是否在原型中保留 | 保留，移到第二行作"产品内深度分析"扩展 |
| Q2 | mock 模式下"刷新"按钮行为 | 重新生成（重置随机种子 = `Date.now()` mod 10000） |
| Q3 | CSV 导出在原型中是否保留 | 保留，前端 blob 直出 |
| Q4 | 是否引入 vue-echarts 还是直接 echarts.init | 用 vue-echarts，文档与社区资源更全 |
| Q5 | "其他"段在 TOP10 环图的颜色 | #CBD5E1 灰，与排行第 11 行一致 |

---

## §12 回滚方案

- git 分支：`feat/static-prototype`，独立分支开发
- 主分支保持当前暗色版本可用
- 失败时直接 `git checkout main`，零数据库迁移影响
