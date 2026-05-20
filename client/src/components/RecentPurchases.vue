<template>
  <div class="card panel">
    <!-- 标题栏 + 时间窗 -->
    <header class="hd">
      <div class="card-title">
        <span class="icon" :style="{ color }">●</span>
        资源异动
        <span class="muted-tag">Resource Activity</span>
      </div>
      <div class="filters">
        <!-- 业务窗 -->
        <div class="win-group">
          <button
            v-for="w in bizWindows"
            :key="w.value"
            class="chip biz"
            :class="{ on: activeWindow === w.value }"
            @click="activeWindow = w.value"
            :title="w.tip"
          >
            {{ w.label }}
          </button>
        </div>
        <span class="win-sep">·</span>
        <div class="win-group">
          <button
            v-for="w in rollingWindows"
            :key="w.value"
            class="chip"
            :class="{ on: activeWindow === w.value }"
            @click="activeWindow = w.value"
          >
            {{ w.label }}
          </button>
        </div>
      </div>
    </header>

    <!-- 副工具条：事件 / 计数（产品过滤已移除，跟随顶部 product 切换） -->
    <div class="toolbar">
      <div class="tool-group">
        <span class="tool-lbl">事件</span>
        <button
          v-for="e in eventFilters"
          :key="e.value"
          class="chip sm"
          :class="['ev-' + e.value, { on: eventFilter === e.value }]"
          @click="eventFilter = e.value"
        >
          <span class="ev-dot" v-if="e.value !== 'all'"></span>
          {{ e.label }}
        </button>
      </div>
      <div class="tool-stats">
        <span class="stat-item up">
          <span class="dot dot-add"></span>新开 <strong>{{ countOpen }}</strong>
        </span>
        <span class="stat-item dn">
          <span class="dot dot-ret"></span>退回 <strong>{{ countReturn }}</strong>
        </span>
        <span class="stat-net">
          净增 <strong :class="netClass">{{ netDelta >= 0 ? '+' : '' }}{{ netDelta }}</strong> 台
        </span>
      </div>
    </div>

    <!-- 表格（已删除"类型"列，因为整页都是当前产品） -->
    <div class="tbl-wrap">
      <table class="tbl">
        <thead>
          <tr>
            <th
              v-for="col in columns"
              :key="col.key"
              :class="[col.cls, { sortable: col.sortable, sorted: sortKey === col.key }]"
              @click="col.sortable && toggleSort(col.key)"
            >
              <span class="th-inner">
                {{ col.label }}
                <span v-if="col.sortable" class="sort-ind">
                  {{ sortKey === col.key ? (sortDir === 'asc' ? '▲' : '▼') : '⇅' }}
                </span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filteredRows.length === 0">
            <td :colspan="columns.length" class="empty-row">当前产品暂无异动记录</td>
          </tr>
          <tr
            v-for="r in filteredRows"
            :key="r.id"
            class="tr"
            :class="'row-' + r.event"
            @click="emit('select-customer', r.customerName)"
          >
            <td class="col-event">
              <span class="ev-tag" :class="'ev-tag-' + r.event">
                <span class="ev-arrow">{{ r.event === 'open' ? '↗' : '↘' }}</span>
                {{ r.event === 'open' ? '新开' : '退回' }}
              </span>
            </td>
            <td class="cell-cust" :title="r.customerName">{{ r.customerName }}</td>
            <td>{{ r.region }}</td>
            <td class="cell-spec" :title="r.hostType">
              <span class="family">{{ displayFamily(r) }}</span>
              <span class="host">{{ r.hostType }}</span>
            </td>
            <td class="col-amount">
              <div class="amt-line">
                <span class="amt-main" :class="'amt-' + r.event">
                  {{ r.event === 'open' ? '+' : '−' }}{{ formatNum(r.primaryQty) }}
                </span>
                <span class="amt-unit">{{ unitLabel }}</span>
              </div>
              <div class="amt-sub">
                <span :class="'amt-' + r.event">{{ r.event === 'open' ? '+' : '−' }}{{ r.count }}</span> 台
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer class="foot-actions">
      <span class="muted">
        数据为静态示例（mock），权限批复后切换为云霄
        <code>/beacon/flow/buy-flow/list</code> + <code>/beacon/flow/return/list</code>
      </span>
      <button class="chip ghost" disabled>导出 CSV（待接入）</button>
    </footer>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { gpuCardModelOf } from '../composables/gpuCatalog';

const props = defineProps({
  product: { type: String, default: 'gpu' },
  color: { type: String, default: '#3b82f6' }
});
const emit = defineEmits(['select-customer']);

/* ========================= 时间窗 ========================= */
const bizWindows = [
  { value: 'today', label: '今日', tip: '今日 0 点至现在' },
  { value: 'thisWeek', label: '本周', tip: '本周一 0 点至现在' },
  { value: 'thisMonth', label: '本月', tip: '本月 1 号 0 点至现在' }
];
const rollingWindows = [
  { value: '1d', label: '过去 1 天' },
  { value: '7d', label: '过去 7 天' },
  { value: '30d', label: '过去 30 天' }
];
const activeWindow = ref('thisWeek');

/* ========================= 事件过滤 ========================= */
const eventFilters = [
  { value: 'all', label: '全部' },
  { value: 'open', label: '新开' },
  { value: 'return', label: '退回' }
];
const eventFilter = ref('all');

/* ========================= 列定义 + 排序（已去除"类型"列） ========================= */
const columns = [
  { key: 'event', label: '事件', cls: 'col-event', sortable: true },
  { key: 'customerName', label: '客户', cls: 'col-cust', sortable: true },
  { key: 'region', label: '可用区', cls: 'col-region', sortable: true },
  { key: 'hostType', label: '机型规格', cls: 'col-spec', sortable: true },
  { key: 'primaryQty', label: '台数 / 卡数', cls: 'col-amount', sortable: true }
];
const sortKey = ref('primaryQty');
const sortDir = ref('desc');

function toggleSort(key) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortKey.value = key;
    sortDir.value = ['primaryQty', 'count'].includes(key) ? 'desc' : 'asc';
  }
}

/* ========================= 当前产品的卡/核单位 ========================= */
const isGpu = computed(() => props.product === 'gpu');
const unitLabel = computed(() => (isGpu.value ? '卡' : '核'));
const productKindFilter = computed(() => (isGpu.value ? 'gpu' : 'cpu'));

/* ========================= Mock 数据 ========================= */
const MOCK = {
  today: [
    {
      id: 'O20260515-01',
      event: 'open',
      customerName: '广州智链教育科技有限公司',
      region: '广州七区',
      productKind: 'gpu',
      instanceFamily: 'GN10X',
      hostType: 'GN10X.20XLARGE320',
      count: 6,
      primaryQty: 48
    },
    {
      id: 'O20260515-02',
      event: 'open',
      customerName: '深圳云脑研究院',
      region: '上海二区',
      productKind: 'gpu',
      instanceFamily: 'PNV4',
      hostType: 'PNV4.20XLARGE320',
      count: 4,
      primaryQty: 32
    },
    {
      id: 'R20260515-01',
      event: 'return',
      customerName: '中山大学',
      region: '广州七区',
      productKind: 'gpu',
      instanceFamily: 'GN7',
      hostType: 'GN7.5XLARGE80',
      count: 2,
      primaryQty: 16
    },
    {
      id: 'O20260515-03',
      event: 'open',
      customerName: '华南师范大学',
      region: '广州六区',
      productKind: 'cpu',
      instanceFamily: 'SA5',
      hostType: 'SA5.4XLARGE32',
      count: 8,
      primaryQty: 256
    }
  ],
  thisWeek: [
    {
      id: 'O20260515-01',
      event: 'open',
      customerName: '广州智链教育科技有限公司',
      region: '广州七区',
      productKind: 'gpu',
      instanceFamily: 'GN10X',
      hostType: 'GN10X.20XLARGE320',
      count: 6,
      primaryQty: 48
    },
    {
      id: 'O20260515-02',
      event: 'open',
      customerName: '深圳云脑研究院',
      region: '上海二区',
      productKind: 'gpu',
      instanceFamily: 'PNV4',
      hostType: 'PNV4.20XLARGE320',
      count: 4,
      primaryQty: 32
    },
    {
      id: 'O20260515-03',
      event: 'open',
      customerName: '华南师范大学',
      region: '广州六区',
      productKind: 'cpu',
      instanceFamily: 'SA5',
      hostType: 'SA5.4XLARGE32',
      count: 8,
      primaryQty: 256
    },
    {
      id: 'R20260515-01',
      event: 'return',
      customerName: '中山大学',
      region: '广州七区',
      productKind: 'gpu',
      instanceFamily: 'GN7',
      hostType: 'GN7.5XLARGE80',
      count: 2,
      primaryQty: 16
    },
    {
      id: 'O20260514-01',
      event: 'open',
      customerName: '清华大学深圳国际研究生院',
      region: '广州七区',
      productKind: 'gpu',
      instanceFamily: 'PNV4',
      hostType: 'PNV4.20XLARGE320',
      count: 8,
      primaryQty: 64
    },
    {
      id: 'O20260514-02',
      event: 'open',
      customerName: '中山大学',
      region: '北京六区',
      productKind: 'cpu',
      instanceFamily: 'SA5',
      hostType: 'SA5.8XLARGE64',
      count: 12,
      primaryQty: 768
    },
    {
      id: 'R20260514-01',
      event: 'return',
      customerName: '杭州智算谷科技',
      region: '上海四区',
      productKind: 'gpu',
      instanceFamily: 'GN7',
      hostType: 'GN7.5XLARGE80',
      count: 3,
      primaryQty: 24
    },
    {
      id: 'O20260513-01',
      event: 'open',
      customerName: '苏州工业园区职业技术学院',
      region: '上海四区',
      productKind: 'gpu',
      instanceFamily: 'GN10X',
      hostType: 'GN10X.10XLARGE160',
      count: 8,
      primaryQty: 64
    },
    {
      id: 'O20260513-02',
      event: 'open',
      customerName: '南方科技大学',
      region: '广州七区',
      productKind: 'gpu',
      instanceFamily: 'PNV4',
      hostType: 'PNV4.20XLARGE320',
      count: 6,
      primaryQty: 48
    },
    {
      id: 'R20260513-01',
      event: 'return',
      customerName: '杭州智算谷科技',
      region: '北京七区',
      productKind: 'cpu',
      instanceFamily: 'S6',
      hostType: 'S6.4XLARGE32',
      count: 5,
      primaryQty: 160
    },
    {
      id: 'O20260512-01',
      event: 'open',
      customerName: '武汉星海未来教育',
      region: '上海五区',
      productKind: 'cpu',
      instanceFamily: 'SA5',
      hostType: 'SA5.4XLARGE32',
      count: 4,
      primaryQty: 128
    },
    {
      id: 'O20260512-02',
      event: 'open',
      customerName: '上海交通大学',
      region: '上海二区',
      productKind: 'gpu',
      instanceFamily: 'PNV4',
      hostType: 'PNV4.20XLARGE320',
      count: 16,
      primaryQty: 128
    },
    {
      id: 'R20260512-01',
      event: 'return',
      customerName: '上海交通大学',
      region: '上海五区',
      productKind: 'gpu',
      instanceFamily: 'GN10X',
      hostType: 'GN10X.10XLARGE160',
      count: 4,
      primaryQty: 32
    },
    {
      id: 'O20260511-01',
      event: 'open',
      customerName: '北京师范大学',
      region: '北京六区',
      productKind: 'gpu',
      instanceFamily: 'GN10X',
      hostType: 'GN10X.20XLARGE320',
      count: 8,
      primaryQty: 64
    }
  ],
  thisMonth: [],
  '1d': [],
  '7d': [],
  '30d': []
};
['thisMonth', '1d', '7d', '30d'].forEach((k) => {
  if (!MOCK[k] || MOCK[k].length === 0) {
    MOCK[k] = k === '1d' ? MOCK.today : MOCK.thisWeek;
  }
});

/* ========================= 当前产品过滤后的数据源 ========================= */
const rawRows = computed(() =>
  (MOCK[activeWindow.value] || []).filter((r) => r.productKind === productKindFilter.value)
);

/* ========================= 过滤 + 排序 ========================= */
const filteredRows = computed(() => {
  let list = rawRows.value;
  if (eventFilter.value !== 'all') list = list.filter((r) => r.event === eventFilter.value);

  const k = sortKey.value;
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    let va = a[k];
    let vb = b[k];
    if (k === 'event') {
      va = a.event === 'open' ? 1 : 2;
      vb = b.event === 'open' ? 1 : 2;
    }
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va ?? '').localeCompare(String(vb ?? ''), 'zh') * dir;
  });
});

/* ========================= 顶部计数（基于当前产品） ========================= */
const countOpen = computed(() => rawRows.value.filter((r) => r.event === 'open').length);
const countReturn = computed(() => rawRows.value.filter((r) => r.event === 'return').length);
const netDelta = computed(() => rawRows.value.reduce((s, r) => s + (r.event === 'open' ? r.count : -r.count), 0));
const netClass = computed(() => (netDelta.value >= 0 ? 'pos' : 'neg'));

function formatNum(n) {
  if (n === null || n === undefined) return '-';
  return Number(n).toLocaleString('en-US');
}

/**
 * 机型规格列首段显示策略：
 *   - GPU 行：优先用 catalog 派生的卡型（如 'T4-16G'），fallback 到原 instanceFamily；
 *   - CPU 行：直接展示 instanceFamily（如 'SA5'），catalog 中无映射。
 */
function displayFamily(row) {
  if (row.productKind === 'gpu') {
    const cardModel = gpuCardModelOf(row.hostType || row.instanceFamily);
    if (cardModel) return cardModel;
  }
  return row.instanceFamily;
}
</script>

<style scoped>
.panel {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}
.card-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-0);
  display: flex;
  align-items: center;
  gap: 8px;
}
.icon {
  font-size: 10px;
}
.muted-tag {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-3);
  letter-spacing: 0.5px;
}

.filters {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.win-group {
  display: flex;
  gap: 4px;
}
.win-sep {
  color: var(--text-3);
  font-size: 14px;
  padding: 0 2px;
}

.chip {
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--text-2);
  background: var(--overlay-2);
  border: 1px solid var(--border);
  cursor: pointer;
  transition: all 0.15s;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.chip:hover {
  background: var(--overlay-3);
}
.chip.on {
  color: #fff;
  background: var(--primary);
  border-color: var(--primary);
}
.chip.biz {
  font-weight: 600;
}
.chip.sm {
  padding: 3px 10px;
  font-size: 11px;
}
.chip.ghost {
  background: transparent;
}
.chip[disabled] {
  opacity: 0.4;
  cursor: not-allowed;
}

.chip.ev-open.on {
  background: #047857;
  border-color: #047857;
}
.chip.ev-return.on {
  background: #b91c1c;
  border-color: #b91c1c;
}
.ev-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  display: inline-block;
}
.chip.ev-open .ev-dot {
  background: #10b981;
}
.chip.ev-return .ev-dot {
  background: #ef4444;
}
.chip.ev-open.on .ev-dot,
.chip.ev-return.on .ev-dot {
  background: #fff;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 8px 10px;
  background: var(--overlay-1);
  border: 1px solid var(--border);
  border-radius: 8px;
}
.tool-group {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tool-lbl {
  font-size: 11px;
  color: var(--text-3);
  margin-right: 2px;
}
.tool-stats {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
  font-size: 12px;
  color: var(--text-2);
  font-family: var(--font-num);
}
.stat-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.stat-item strong {
  color: var(--text-0);
  font-weight: 700;
}
.stat-item.up strong {
  color: #047857;
}
.stat-item.dn strong {
  color: #b91c1c;
}
.stat-net {
  padding-left: 12px;
  border-left: 1px solid var(--border);
}
.stat-net strong.pos {
  color: #047857;
}
.stat-net strong.neg {
  color: #b91c1c;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}
.dot-add {
  background: #10b981;
  box-shadow: 0 0 6px rgba(16, 185, 129, 0.5);
}
.dot-ret {
  background: #ef4444;
  box-shadow: 0 0 6px rgba(239, 68, 68, 0.5);
}

.tbl-wrap {
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--bg-1);
}
.tbl {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.tbl thead th {
  background: var(--overlay-1);
  color: var(--text-2);
  font-weight: 600;
  text-align: left;
  padding: 9px 12px;
  font-size: 11px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
  user-select: none;
}
.tbl thead th.sortable {
  cursor: pointer;
  transition:
    background 0.12s,
    color 0.12s;
}
.tbl thead th.sortable:hover {
  background: var(--overlay-2);
  color: var(--text-0);
}
.tbl thead th.sorted {
  color: var(--primary);
}
.th-inner {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.sort-ind {
  font-size: 9px;
  color: var(--text-3);
  font-family: var(--font-num);
  opacity: 0.7;
}
.tbl thead th.sorted .sort-ind {
  color: var(--primary);
  opacity: 1;
}
.col-amount .th-inner {
  justify-content: flex-end;
  width: 100%;
}

.tbl tbody td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--border);
  color: var(--text-1);
  vertical-align: middle;
}
.tbl tbody tr:last-child td {
  border-bottom: none;
}
.tr {
  cursor: pointer;
  transition: background 0.15s;
}
.tr:hover {
  background: var(--overlay-3);
}
.row-return td:first-child {
  box-shadow: inset 3px 0 0 0 #ef4444;
}
.row-open td:first-child {
  box-shadow: inset 3px 0 0 0 #10b981;
}

.col-event {
  width: 84px;
}
.col-cust {
  min-width: 200px;
}
.col-region {
  width: 100px;
}
.col-spec {
  min-width: 220px;
}
.col-amount {
  width: 130px;
  text-align: right;
}

.cell-cust {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 260px;
}
.empty-row {
  text-align: center;
  color: var(--text-3);
  padding: 28px 0;
}

.ev-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
}
.ev-tag-open {
  color: #047857;
  background: rgba(16, 185, 129, 0.14);
}
.ev-tag-return {
  color: #b91c1c;
  background: rgba(239, 68, 68, 0.12);
}
.ev-arrow {
  font-size: 11px;
  line-height: 1;
}

.cell-spec {
  line-height: 1.3;
}
.cell-spec .family {
  display: inline-block;
  font-family: var(--font-num);
  font-weight: 700;
  color: var(--text-0);
  margin-right: 6px;
}
.cell-spec .host {
  font-family: var(--font-num);
  font-size: 11px;
  color: var(--text-3);
}

.col-amount {
  font-family: var(--font-num);
}
.amt-line {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 3px;
}
.amt-main {
  font-size: 15px;
  font-weight: 700;
}
.amt-unit {
  font-size: 10px;
  color: var(--text-3);
}
.amt-sub {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 1px;
}
.amt-open {
  color: #047857;
}
.amt-return {
  color: #b91c1c;
}

.foot-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  gap: 10px;
  flex-wrap: wrap;
}
.foot-actions code {
  font-family: var(--font-num);
  font-size: 11px;
  background: var(--overlay-2);
  padding: 1px 5px;
  border-radius: 3px;
  color: var(--text-2);
}
.muted {
  color: var(--text-3);
  font-size: 11px;
}

@media (max-width: 900px) {
  .col-region {
    display: none;
  }
  .win-sep {
    display: none;
  }
  .filters {
    width: 100%;
  }
  .tool-stats {
    width: 100%;
    margin-left: 0;
  }
}
</style>
