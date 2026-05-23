<template>
  <div class="card cmp">
    <header class="chart-hd">
      <div class="card-title">
        <span class="icon">⊞</span>
        TOP 10 客户多月对比
      </div>
      <div class="muted">
        {{ data?.months?.length ? `${data.months[0]} ~ ${data.months[data.months.length - 1]}` : '-' }}
      </div>
    </header>

    <!-- 视角切换 + 搜索 -->
    <div class="toolbar" v-if="data?.matrix?.length">
      <div class="tabs">
        <button
          v-for="t in TABS"
          :key="t.id"
          class="tab"
          :class="{ on: viewMode === t.id }"
          @click="viewMode = t.id"
          :title="t.desc"
        >
          {{ t.label }}
        </button>
      </div>
      <div class="search">
        <span class="search-icon">⌕</span>
        <input v-model="keyword" type="text" placeholder="搜索客户名…" class="search-input" />
        <button v-if="keyword" class="search-clear" @click="keyword = ''" title="清除">×</button>
      </div>
    </div>

    <div v-if="loading" class="skeleton" style="width: 100%; height: 300px"></div>
    <div v-else-if="!data?.matrix?.length" class="empty">暂无数据</div>
    <div v-else class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th class="col-no">#</th>
            <th class="col-name">客户</th>
            <th v-for="m in data.months" :key="m" class="col-m">{{ m }}</th>
            <th class="col-mom">环比</th>
            <th class="col-vol">波动</th>
            <th class="col-rank">{{ rankLabel }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, idx) in displayRows" :key="r.customer">
            <td class="col-no num">{{ idx + 1 }}</td>
            <td class="col-name link" :title="r.customer" @click="emit('select-customer', r.customer)">
              <span v-html="highlight(r.customer)"></span>
            </td>
            <td v-for="(v, i) in r.values" :key="i" class="col-m num">
              <div class="cell">
                <span class="cell-val">{{ formatNumber(v) }}</span>
                <span class="bar" :style="barStyle(v)"></span>
              </div>
            </td>
            <td class="col-mom num" :class="changeClass(r.values)">
              {{ lastChange(r.values) }}
            </td>
            <td class="col-vol num" :class="volClass(r.values)">
              {{ volatility(r.values) }}
            </td>
            <td class="col-rank num" :class="rankColorClass(r)">
              {{ rankValue(r) }}
            </td>
          </tr>
          <tr v-if="!displayRows.length">
            <td :colspan="3 + (data.months?.length || 0) + 2" class="empty-row">没有匹配 "{{ keyword }}" 的客户</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { formatNumber } from '../composables/format';

const props = defineProps({
  data: { type: Object, default: null },
  unit: { type: String, default: '' },
  loading: { type: Boolean, default: false }
});
const emit = defineEmits(['select-customer']);

/* 视角配置 */
const TABS = [
  { id: 'volume', label: '总量最大', desc: '按本月数值降序' },
  { id: 'growth', label: '增长最快', desc: '按最新环比涨幅降序' },
  { id: 'volatility', label: '波动最大', desc: '按 CV（标准差/均值）降序' }
];
const viewMode = ref('volume');
const keyword = ref('');

/* 全局最大值（用于进度条） */
const globalMax = computed(() => {
  if (!props.data?.matrix?.length) return 1;
  let max = 0;
  for (const r of props.data.matrix) {
    for (const v of r.values) {
      if (v > max) max = v;
    }
  }
  return Math.max(1, max);
});

function barStyle(v) {
  const pct = Math.max(0, Math.min(100, (v / globalMax.value) * 100));
  return {
    width: pct + '%',
    background: 'linear-gradient(90deg, rgba(59,130,246,0.45), rgba(139,92,246,0.45))'
  };
}
function lastChangeRatio(values) {
  if (!values || values.length < 2) return null;
  const prev = values[values.length - 2];
  const cur = values[values.length - 1];
  if (!prev) return null;
  return ((cur - prev) / prev) * 100;
}
function lastChange(values) {
  const r = lastChangeRatio(values);
  if (r === null) return '-';
  return (r > 0 ? '+' : '') + r.toFixed(1) + '%';
}
function changeClass(values) {
  const r = lastChangeRatio(values);
  if (r === null || r === 0) return '';
  return r > 0 ? 'up' : 'down';
}
function cvRatio(values) {
  if (!values || values.length < 2) return null;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  if (mean === 0) return null;
  const std = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
  return (std / mean) * 100;
}
function volatility(values) {
  const cv = cvRatio(values);
  if (cv === null) return '-';
  return cv.toFixed(1) + '%';
}
function volClass(values) {
  const cv = cvRatio(values);
  if (cv === null) return '';
  if (cv > 40) return 'warn';
  if (cv > 20) return 'mid';
  return '';
}

/* 排序 */
const enrichedRows = computed(() => {
  const rows = props.data?.matrix || [];
  return rows.map((r) => {
    const last = r.values[r.values.length - 1] || 0;
    return {
      ...r,
      _last: last,
      _growth: lastChangeRatio(r.values),
      _cv: cvRatio(r.values)
    };
  });
});

const sortedRows = computed(() => {
  const rows = [...enrichedRows.value];
  switch (viewMode.value) {
    case 'growth':
      return rows.sort((a, b) => (b._growth ?? -Infinity) - (a._growth ?? -Infinity));
    case 'volatility':
      return rows.sort((a, b) => (b._cv ?? -Infinity) - (a._cv ?? -Infinity));
    case 'volume':
    default:
      return rows.sort((a, b) => b._last - a._last);
  }
});

const displayRows = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return sortedRows.value;
  return sortedRows.value.filter((r) => r.customer.toLowerCase().includes(kw));
});

/* 视角列 */
const rankLabel = computed(() => {
  if (viewMode.value === 'growth') return '涨幅';
  if (viewMode.value === 'volatility') return 'CV';
  return '本月值';
});
function rankValue(r) {
  if (viewMode.value === 'growth') {
    if (r._growth === null) return '-';
    return (r._growth > 0 ? '+' : '') + r._growth.toFixed(1) + '%';
  }
  if (viewMode.value === 'volatility') {
    if (r._cv === null) return '-';
    return r._cv.toFixed(1) + '%';
  }
  return formatNumber(r._last);
}
function rankColorClass(r) {
  if (viewMode.value === 'growth') {
    if (r._growth === null) return '';
    if (r._growth >= 30) return 'rank-hi up';
    if (r._growth > 0) return 'up';
    if (r._growth < 0) return 'down';
    return '';
  }
  if (viewMode.value === 'volatility') {
    if (r._cv === null) return '';
    if (r._cv > 40) return 'rank-hi warn';
    if (r._cv > 20) return 'mid';
    return '';
  }
  return 'rank-hi';
}

/* 关键词高亮 */
function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[c]
  );
}
function highlight(name) {
  const safe = escapeHtml(name);
  const kw = keyword.value.trim();
  if (!kw) return safe;
  const re = new RegExp(escapeHtml(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return safe.replace(re, (m) => `<mark>${m}</mark>`);
}
</script>

<style scoped>
.cmp {
  padding: 18px;
}
.chart-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.icon {
  color: var(--primary);
  font-size: 14px;
}
.muted {
  color: var(--text-3);
  font-size: 12px;
  font-family: var(--font-num);
}
.empty {
  color: var(--text-3);
  text-align: center;
  padding: 40px 10px;
}
.empty-row {
  color: var(--text-3);
  text-align: center;
  padding: 24px 10px;
  font-size: 12px;
}

/* 工具条 */
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.tabs {
  display: inline-flex;
  background: var(--overlay-2);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px;
}
.tab {
  padding: 5px 14px;
  border: none;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s;
}
.tab:hover {
  color: var(--text-1);
}
.tab.on {
  background: var(--primary);
  color: #fff;
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(59, 130, 246, 0.35);
}

.search {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--overlay-2);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 4px 12px;
  min-width: 200px;
}
.search:focus-within {
  border-color: rgba(59, 130, 246, 0.6);
}
.search-icon {
  color: var(--text-3);
  font-size: 13px;
}
.search-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--text-0);
  font-size: 12px;
  padding: 2px 0;
}
.search-input::placeholder {
  color: var(--text-3);
}
.search-clear {
  background: transparent;
  border: none;
  color: var(--text-3);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}
.search-clear:hover {
  color: var(--text-0);
}

.table-wrap {
  overflow-x: auto;
}
.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  min-width: 720px;
}
thead th {
  text-align: left;
  padding: 10px 12px;
  font-weight: 500;
  color: var(--text-2);
  border-bottom: 1.5px solid var(--border);
  background: var(--overlay-1);
  position: sticky;
  top: 0;
  font-size: 12px;
}
tbody td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  color: var(--text-1);
}
tbody tr:hover td {
  background: var(--overlay-2);
}

.col-no {
  width: 36px;
  color: var(--text-3);
  text-align: center;
}
.col-name {
  max-width: 200px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.col-name.link {
  color: var(--primary);
  cursor: pointer;
  position: relative;
  font-weight: 500;
}
.col-name.link:hover {
  color: #1d4ed8;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
}
.col-name :deep(mark) {
  background: rgba(245, 158, 11, 0.35);
  color: #92400e;
  padding: 0 2px;
  border-radius: 2px;
}
.col-m {
  min-width: 90px;
}
.col-mom,
.col-vol,
.col-rank {
  min-width: 70px;
  text-align: right;
}
.cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cell-val {
  font-size: 12px;
}
.cell .bar {
  height: 3px;
  border-radius: 2px;
  display: block;
  transition: width 0.3s ease;
}

.up {
  color: #059669;
}
.down {
  color: #dc2626;
}
.mid {
  color: #b45309;
}
.warn {
  color: #b91c1c;
  font-weight: 600;
}
.rank-hi {
  font-weight: 700;
}

@media (max-width: 720px) {
  .toolbar {
    gap: 8px;
  }
  .search {
    min-width: 0;
    flex: 1;
  }
}
</style>
