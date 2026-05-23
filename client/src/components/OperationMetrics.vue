<template>
  <div class="card op-metrics">
    <header class="op-hd">
      <div class="card-title">
        <span class="dot" style="background: #6366f1"></span>
        运营健康指标 <span class="op-sub">Operation Metrics</span>
      </div>
      <div class="op-actions">
        <select v-model="selectedDays" class="op-select">
          <option :value="30">近 30 天</option>
          <option :value="90">近 90 天</option>
          <option :value="180">近 180 天</option>
          <option :value="365">近 1 年</option>
        </select>
        <button class="op-refresh" :disabled="loading" @click="$emit('refresh')">
          {{ loading ? '加载中…' : '刷新' }}
        </button>
      </div>
    </header>

    <div v-if="loading" class="skeleton" style="width: 100%; height: 320px"></div>
    <div v-else-if="!hasData" class="empty">
      <template v-if="source === 'unavailable'">云霄凭证未配置，无法获取运营指标</template>
      <template v-else>暂无数据</template>
    </div>
    <template v-else>
      <!-- KPI 卡片行 -->
      <div class="kpi-row">
        <div v-for="kpi in kpiCards" :key="kpi.key" class="kpi-card" :class="kpi.colorClass">
          <div class="kpi-label">{{ kpi.label }}</div>
          <div class="kpi-value">
            {{ kpi.value }}<span class="kpi-unit">{{ kpi.unit }}</span>
          </div>
          <div class="kpi-trend" :class="kpi.trendClass">{{ kpi.trend }}</div>
        </div>
      </div>

      <!-- 指标趋势图区域 -->
      <div class="chart-tabs">
        <button
          v-for="tab in chartTabs"
          :key="tab.key"
          class="tab-btn"
          :class="{ active: activeTab === tab.key }"
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="chart-body">
        <svg :viewBox="`0 0 ${W} ${H}`" class="svg" preserveAspectRatio="none">
          <!-- 网格线 -->
          <g stroke="var(--grid-line)" stroke-width="0.5">
            <line v-for="t in yTicks" :key="'g' + t.v" :x1="padL" :x2="W - padR" :y1="t.y" :y2="t.y" />
          </g>
          <!-- 面积 -->
          <path :d="areaPath" :fill="activeColor" opacity="0.1" />
          <!-- 折线 -->
          <polyline :points="linePath" fill="none" :stroke="activeColor" stroke-width="2" />
          <!-- 数据点 -->
          <circle
            v-for="(pt, i) in chartPoints"
            :key="'pt' + i"
            :cx="pt.x"
            :cy="pt.y"
            :r="hoverIdx === i ? 4 : 2"
            :fill="activeColor"
            style="transition: r 0.1s"
          />
          <!-- X 轴日期 -->
          <g fill="var(--text-2)" font-size="10">
            <text v-for="t in xTicks" :key="'x' + t.x" :x="t.x" :y="H - 4" text-anchor="middle">{{ t.label }}</text>
          </g>
          <!-- Y 轴刻度 -->
          <g fill="var(--text-3)" font-size="10">
            <text v-for="t in yTicks" :key="'y' + t.v" :x="padL - 6" :y="t.y + 3" text-anchor="end">{{ t.label }}</text>
          </g>
          <!-- 悬浮区域 -->
          <rect
            v-for="(_, i) in chartPoints"
            :key="'h' + i"
            :x="chartPoints[i].x - bandW / 2"
            :y="padT"
            :width="bandW"
            :height="H - padT - padB"
            fill="transparent"
            @mouseenter="hoverIdx = i"
            @mouseleave="hoverIdx = -1"
          />
        </svg>
        <!-- Tooltip -->
        <div v-if="hoverIdx >= 0" class="tip" :style="tipStyle">
          <div class="tip-hd">{{ filteredItems[hoverIdx].date }}</div>
          <div v-for="tab in chartTabs" :key="'tv' + tab.key" class="tip-row">
            <span class="tip-dot" :style="{ background: tab.color }"></span>
            {{ tab.label }}：<b>{{ formatMetricValue(filteredItems[hoverIdx][tab.key], tab) }}</b>
          </div>
        </div>
      </div>

      <!-- 资源库存概览 -->
      <div class="stock-section">
        <div class="stock-title">资源库存概览（最新）</div>
        <div class="stock-row">
          <div class="stock-item">
            <div class="stock-label">CPU 总量</div>
            <div class="stock-val">{{ formatCpu(latestItem.cpuTotal) }}</div>
          </div>
          <div class="stock-item">
            <div class="stock-label">CPU 库存</div>
            <div class="stock-val">{{ formatCpu(latestItem.cpuStock) }}</div>
          </div>
          <div class="stock-item">
            <div class="stock-label">空闲 CPU</div>
            <div class="stock-val">{{ formatCpu(latestItem.cpuEmpty) }}</div>
          </div>
          <div class="stock-item">
            <div class="stock-label">在线可用</div>
            <div class="stock-val">{{ formatCpu(latestItem.cpuOnlineAvailable) }}</div>
          </div>
          <div class="stock-item">
            <div class="stock-label">预留空闲</div>
            <div class="stock-val">{{ formatCpu(latestItem.cpuReservedIdle) }}</div>
          </div>
          <div class="stock-item">
            <div class="stock-label">库存池水位</div>
            <div class="stock-val">{{ formatCpu(latestItem.stockPoolLevel) }}</div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';

const props = defineProps({
  data: { type: Object, default: null },
  loading: { type: Boolean, default: false }
});

const emit = defineEmits(['refresh', 'update:days']);

const selectedDays = ref(90);
const activeTab = ref('healthScore');
const hoverIdx = ref(-1);

watch(selectedDays, (v) => emit('update:days', v));

// 图表尺寸常量
const W = 720,
  H = 260;
const padL = 46,
  padR = 16,
  padT = 14,
  padB = 28;

const source = computed(() => props.data?.source || '');
const hasData = computed(() => props.data?.items?.length > 0);
const filteredItems = computed(() => props.data?.items || []);
const latestItem = computed(() => {
  const items = filteredItems.value;
  return items.length > 0 ? items[items.length - 1] : {};
});

const chartTabs = [
  { key: 'healthScore', label: '健康分', color: '#6366f1', unit: '分', format: 'score' },
  { key: 'sellRate', label: '售卖率', color: '#3b82f6', unit: '%', format: 'pct' },
  { key: 'activity', label: '活跃率', color: '#10b981', unit: '%', format: 'pct' },
  { key: 'sla', label: 'SLA', color: '#f59e0b', unit: '%', format: 'pct' },
  { key: 'buyDeliveryDays', label: '采购交付', color: '#ef4444', unit: '天', format: 'days' },
  { key: 'moveDeliveryDays', label: '迁移交付', color: '#ec4899', unit: '天', format: 'days' }
];

const activeColor = computed(() => {
  const tab = chartTabs.find((t) => t.key === activeTab.value);
  return tab?.color || '#6366f1';
});

// KPI 卡片
const kpiCards = computed(() => {
  const latest = latestItem.value;
  const items = filteredItems.value;
  const prev = items.length > 1 ? items[items.length - 2] : null;

  function trendText(cur, prevVal, suffix = '') {
    if (prevVal == null || cur == null) return '-';
    const diff = cur - prevVal;
    const sign = diff > 0 ? '+' : '';
    return `${sign}${diff.toFixed(2)}${suffix}`;
  }
  function trendClass(cur, prevVal, higherIsBetter = true) {
    if (prevVal == null || cur == null) return '';
    const diff = cur - prevVal;
    if (diff === 0) return '';
    return diff > 0 === higherIsBetter ? 'trend-up' : 'trend-down';
  }

  return [
    {
      key: 'healthScore',
      label: '健康分',
      value: latest.healthScore ?? '-',
      unit: '分',
      colorClass: 'kpi-purple',
      trend: trendText(latest.healthScore, prev?.healthScore, '分'),
      trendClass: trendClass(latest.healthScore, prev?.healthScore)
    },
    {
      key: 'sellRate',
      label: '售卖率',
      value: latest.sellRate ?? '-',
      unit: '%',
      colorClass: 'kpi-blue',
      trend: trendText(latest.sellRate, prev?.sellRate, '%'),
      trendClass: trendClass(latest.sellRate, prev?.sellRate)
    },
    {
      key: 'sla',
      label: 'SLA',
      value: latest.sla ?? '-',
      unit: '%',
      colorClass: 'kpi-amber',
      trend: trendText(latest.sla, prev?.sla, '%'),
      trendClass: trendClass(latest.sla, prev?.sla)
    },
    {
      key: 'buyDeliveryDays',
      label: '采购交付',
      value: latest.buyDeliveryDays ?? '-',
      unit: '天',
      colorClass: 'kpi-red',
      trend: trendText(latest.buyDeliveryDays, prev?.buyDeliveryDays, '天'),
      trendClass: trendClass(latest.buyDeliveryDays, prev?.buyDeliveryDays, false) // 越少越好
    }
  ];
});

// 图表数据
const chartValues = computed(() => filteredItems.value.map((it) => Number(it[activeTab.value]) || 0));
const maxVal = computed(() => Math.max(1, ...chartValues.value) * 1.1);
const minVal = computed(() => {
  const m = Math.min(...chartValues.value);
  return m > 0 ? m * 0.9 : 0;
});

const chartPoints = computed(() => {
  const n = filteredItems.value.length;
  if (!n) return [];
  return chartValues.value.map((v, i) => ({
    x: n === 1 ? (W - padL - padR) / 2 + padL : padL + (i * (W - padL - padR)) / (n - 1),
    y: padT + ((maxVal.value - v) / (maxVal.value - minVal.value || 1)) * (H - padT - padB)
  }));
});

const bandW = computed(() => {
  const n = filteredItems.value.length;
  return n > 1 ? (W - padL - padR) / (n - 1) : W - padL - padR;
});

const linePath = computed(() => chartPoints.value.map((p) => `${p.x},${p.y}`).join(' '));

const areaPath = computed(() => {
  const pts = chartPoints.value;
  if (!pts.length) return '';
  const bottom = H - padB;
  const lineStr = pts.map((p) => `L${p.x},${p.y}`).join(' ');
  return `M${pts[0].x},${bottom} ${lineStr} L${pts[pts.length - 1].x},${bottom} Z`;
});

const xTicks = computed(() => {
  const items = filteredItems.value;
  if (!items.length) return [];
  const step = Math.max(1, Math.ceil(items.length / 10));
  const arr = [];
  for (let i = 0; i < items.length; i += step) {
    const x = items.length === 1 ? (W - padL - padR) / 2 + padL : padL + (i * (W - padL - padR)) / (items.length - 1);
    arr.push({ label: items[i].date?.slice(5) || '', x });
  }
  return arr;
});

const yTicks = computed(() => {
  const range = maxVal.value - minVal.value || 1;
  return [0, 0.25, 0.5, 0.75, 1].map((p) => {
    const v = minVal.value + range * (1 - p);
    const y = padT + p * (H - padT - padB);
    return { v, y, label: v >= 1000 ? (v / 1000).toFixed(1) + 'K' : v.toFixed(1) };
  });
});

const tipStyle = computed(() => {
  if (hoverIdx.value < 0) return { display: 'none' };
  const pt = chartPoints.value[hoverIdx.value];
  const xPct = ((pt?.x || 0) / W) * 100;
  const onLeft = xPct > 60;
  return {
    left: onLeft ? 'auto' : `${xPct + 1}%`,
    right: onLeft ? `${100 - xPct + 1}%` : 'auto',
    top: '8px'
  };
});

function formatMetricValue(v, tab) {
  if (v == null) return '-';
  if (tab.format === 'pct') return v.toFixed(2) + '%';
  if (tab.format === 'days') return v.toFixed(1) + '天';
  return v.toFixed(2);
}

function formatCpu(v) {
  if (!v) return '-';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M 核';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K 核';
  return v.toLocaleString() + ' 核';
}
</script>

<style scoped>
.op-metrics {
  padding: 16px;
}

.op-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  flex-wrap: wrap;
  gap: 8px;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: 0 0 10px currentColor;
}
.op-sub {
  color: var(--text-3);
  font-size: 12px;
  font-weight: 400;
  margin-left: 6px;
}

.op-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}
.op-select {
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 12px;
  background: var(--card-bg);
  color: var(--text-1);
  cursor: pointer;
}
.op-refresh {
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 12px;
  background: var(--card-bg);
  color: var(--text-1);
  cursor: pointer;
  transition: all 0.15s;
}
.op-refresh:hover:not(:disabled) {
  border-color: var(--primary);
  color: var(--primary);
}
.op-refresh:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* KPI 卡片 */
.kpi-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}
.kpi-card {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--bg-1);
  border: 1px solid var(--border);
}
.kpi-label {
  font-size: 12px;
  color: var(--text-2);
  margin-bottom: 4px;
}
.kpi-value {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.5px;
}
.kpi-unit {
  font-size: 12px;
  color: var(--text-2);
  font-weight: 400;
  margin-left: 2px;
}
.kpi-trend {
  font-size: 11px;
  margin-top: 2px;
}
.trend-up {
  color: #059669;
}
.trend-down {
  color: #dc2626;
}

.kpi-purple .kpi-value {
  color: #6366f1;
}
.kpi-blue .kpi-value {
  color: #3b82f6;
}
.kpi-amber .kpi-value {
  color: #f59e0b;
}
.kpi-red .kpi-value {
  color: #ef4444;
}

/* Tab 切换 */
.chart-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.tab-btn {
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 14px;
  font-size: 12px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: all 0.15s;
}
.tab-btn:hover {
  border-color: var(--primary);
  color: var(--primary);
}
.tab-btn.active {
  background: var(--primary);
  color: #fff;
  border-color: var(--primary);
}

/* 图表 */
.chart-body {
  position: relative;
}
.svg {
  width: 100%;
  height: 260px;
  display: block;
}

.empty {
  height: 200px;
  display: grid;
  place-items: center;
  color: var(--text-3);
  font-size: 14px;
}

.tip {
  position: absolute;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 12px;
  min-width: 180px;
  pointer-events: none;
  z-index: 4;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.15);
}
.tip-hd {
  font-weight: 600;
  margin-bottom: 6px;
  color: var(--text-0);
}
.tip-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 2px 0;
}
.tip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

/* 资源库存 */
.stock-section {
  margin-top: 16px;
}
.stock-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border);
}
.stock-row {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 10px;
}
.stock-item {
  text-align: center;
  padding: 8px 4px;
  border-radius: 8px;
  background: var(--bg-1);
}
.stock-label {
  font-size: 11px;
  color: var(--text-2);
  margin-bottom: 4px;
}
.stock-val {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-0);
}

@media (max-width: 900px) {
  .kpi-row {
    grid-template-columns: repeat(2, 1fr);
  }
  .stock-row {
    grid-template-columns: repeat(3, 1fr);
  }
}
@media (max-width: 600px) {
  .kpi-row {
    grid-template-columns: 1fr;
  }
  .stock-row {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
