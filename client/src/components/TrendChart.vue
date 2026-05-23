<template>
  <div class="card chart">
    <header class="chart-hd">
      <div class="card-title">
        <span class="dot" :style="{ background: color }"></span>
        消耗趋势（TOP10 客户 + 其他）
      </div>
      <div class="chart-hd-right">
        <span class="muted">{{ trend?.months?.length || 0 }} 个月</span>
      </div>
    </header>
    <div class="chart-body" ref="bodyRef">
      <div v-if="loading" class="skeleton" style="width: 100%; height: 280px"></div>
      <div v-else-if="!trend || !trend.months?.length" class="empty">暂无数据</div>
      <template v-else>
        <svg :viewBox="`0 0 ${W} ${H}`" class="svg" preserveAspectRatio="xMidYMid meet">
          <!-- Y 网格线 -->
          <g stroke="var(--grid-line)" stroke-width="0.5">
            <line
              v-for="i in 4"
              :key="i"
              :x1="padL"
              :x2="W - padR"
              :y1="padT + ((H - padT - padB) * i) / 4"
              :y2="padT + ((H - padT - padB) * i) / 4"
            />
          </g>
          <!-- 堆叠柱状图 -->
          <g v-for="(month, mi) in trend.months" :key="'col-' + mi">
            <rect
              v-for="(seg, si) in stackedBars[mi]"
              :key="si"
              :x="xOf(mi) - barWidth / 2"
              :y="seg.y"
              :width="barWidth"
              :height="seg.h"
              :fill="seg.color"
              :opacity="hoverIdx === -1 || hoverIdx === mi ? 0.85 : 0.45"
              rx="2"
              style="transition: opacity 0.15s"
            />
          </g>
          <!-- Y 轴刻度 -->
          <g fill="var(--text-3)" font-size="10">
            <text v-for="t in yTicks" :key="t.v" :x="padL - 6" :y="t.y + 3" text-anchor="end">{{ t.label }}</text>
          </g>
          <!-- X 月份标签 -->
          <g fill="var(--text-2)" font-size="10">
            <text v-for="(m, i) in xTicks" :key="m.x" :x="m.x" :y="H - 6" text-anchor="middle">{{ m.label }}</text>
          </g>
          <!-- Hover 指示线 -->
          <line
            v-if="hoverIdx >= 0"
            :x1="xOf(hoverIdx)"
            :x2="xOf(hoverIdx)"
            :y1="padT"
            :y2="H - padB"
            stroke="var(--grid-cursor)"
            stroke-dasharray="3 3"
            stroke-width="0.8"
          />
          <!-- hit areas -->
          <rect
            v-for="(_, i) in trend.months"
            :key="'h' + i"
            :x="xOf(i) - bandW / 2"
            :y="padT"
            :width="bandW"
            :height="H - padT - padB"
            fill="transparent"
            @mouseenter="hoverIdx = i"
            @mouseleave="hoverIdx = -1"
            @click="emit('select-month', trend.months[i])"
          />
        </svg>

        <!-- Legend -->
        <div class="legend">
          <span
            v-for="(s, i) in trend.series"
            :key="s.customer"
            class="legend-item"
            :style="{ color: colorOf(i, s.customer === '其他') }"
            @click="emit('select-customer', s.customer)"
          >
            <span class="legend-dot" :style="{ background: colorOf(i, s.customer === '其他') }"></span>
            <span class="legend-name">{{ s.customer }}</span>
          </span>
        </div>

        <!-- Tooltip -->
        <div v-if="hoverIdx >= 0 && trend" class="tooltip" :style="tipStyle">
          <div class="tip-hd">{{ trend.months[hoverIdx] }}</div>
          <div class="tip-total">
            总量：<b class="num">{{ formatNumber(trend.totals[hoverIdx]) }}</b> {{ trend.unit }}
          </div>
          <div v-for="(s, i) in trend.series.slice(0, 6)" :key="s.customer" class="tip-row">
            <span class="tip-dot" :style="{ background: colorOf(i, s.customer === '其他') }"></span>
            <span class="tip-name">{{ s.customer }}</span>
            <span class="num tip-val">{{ formatNumber(s.values[hoverIdx]) }}</span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { formatNumber } from '../composables/format';

const props = defineProps({
  trend: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  color: { type: String, default: '#3b82f6' }
});
const emit = defineEmits(['select-month', 'select-customer']);

const W = 640,
  H = 320;
const padL = 48,
  padR = 18,
  padT = 20,
  padB = 30;

const bodyRef = ref(null);
const hoverIdx = ref(-1);

const palette = [
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#6366f1',
  '#f97316',
  '#14b8a6',
  '#a855f7'
];
function colorOf(i, isOther) {
  if (isOther) return 'rgba(148,163,184,0.5)';
  return palette[i % palette.length];
}

const maxY = computed(() => {
  if (!props.trend?.totals?.length) return 1;
  return Math.max(1, ...props.trend.totals) * 1.05;
});

function xOf(i) {
  const count = props.trend?.months?.length || 1;
  if (count === 1) return (W - padL - padR) / 2 + padL;
  return padL + (i + 0.5) * ((W - padL - padR) / count);
}

function yOf(v) {
  return H - padB - (v / maxY.value) * (H - padT - padB);
}

const bandW = computed(() => {
  const count = props.trend?.months?.length || 1;
  return (W - padL - padR) / count;
});

const barWidth = computed(() => {
  return Math.min(28, bandW.value * 0.6);
});

// 构建堆叠柱状图数据
const stackedBars = computed(() => {
  if (!props.trend?.series?.length) return [];
  const n = props.trend.months.length;
  const series = props.trend.series;
  const result = [];

  for (let mi = 0; mi < n; mi++) {
    let cumulative = 0;
    const segments = [];
    // 从底部向上堆叠（倒序排列使大客户在上面）
    for (let si = series.length - 1; si >= 0; si--) {
      const s = series[si];
      const val = Number(s.values[mi]) || 0;
      if (val <= 0) continue;
      const bottom = cumulative;
      cumulative += val;
      const yBottom = yOf(bottom);
      const yTop = yOf(cumulative);
      segments.push({
        color: colorOf(si, s.customer === '其他'),
        y: yTop,
        h: Math.max(0, yBottom - yTop)
      });
    }
    result.push(segments);
  }
  return result;
});

const yTicks = computed(() => {
  const m = maxY.value;
  return [0, 0.25, 0.5, 0.75, 1].map((p) => ({
    v: m * p,
    y: padT + (H - padT - padB) * (1 - p),
    label: formatNumber(m * p, 1)
  }));
});

const xTicks = computed(() => {
  if (!props.trend?.months?.length) return [];
  const months = props.trend.months;
  const step = Math.max(1, Math.ceil(months.length / 8));
  const arr = [];
  for (let i = 0; i < months.length; i += step) {
    arr.push({ label: months[i].slice(2), x: xOf(i) });
  }
  if (arr[arr.length - 1]?.label !== months[months.length - 1].slice(2)) {
    arr.push({ label: months[months.length - 1].slice(2), x: xOf(months.length - 1) });
  }
  return arr;
});

const tipStyle = computed(() => {
  if (hoverIdx.value < 0) return { display: 'none' };
  const xPercent = (xOf(hoverIdx.value) / W) * 100;
  const onLeft = xPercent > 60;
  return {
    left: onLeft ? 'auto' : `${xPercent + 2}%`,
    right: onLeft ? `${100 - xPercent + 2}%` : 'auto',
    top: '12px'
  };
});
</script>

<style scoped>
.chart {
  padding: 18px 18px 14px;
  display: flex;
  flex-direction: column;
}
.chart-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: 0 0 10px currentColor;
}
.muted {
  color: var(--text-3);
  font-size: 12px;
}
.chart-body {
  position: relative;
}
.svg {
  width: 100%;
  height: 300px;
  display: block;
}
.empty {
  height: 280px;
  display: grid;
  place-items: center;
  color: var(--text-3);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-top: 12px;
  max-height: 60px;
  overflow-y: auto;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  transition: background 0.15s;
}
.legend-item:hover {
  background: var(--overlay-3);
}
.legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  flex-shrink: 0;
}
.legend-name {
  color: var(--text-1);
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tooltip {
  position: absolute;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 8px 10px;
  min-width: 180px;
  max-width: 260px;
  font-size: 11px;
  pointer-events: none;
  box-shadow: 0 8px 28px rgba(15, 23, 42, 0.15);
  z-index: 5;
}
.tip-hd {
  font-weight: 600;
  color: var(--text-0);
  margin-bottom: 4px;
}
.tip-total {
  color: var(--text-1);
  margin-bottom: 4px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--border);
}
.tip-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 2px 0;
}
.tip-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  flex-shrink: 0;
}
.tip-name {
  flex: 1;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tip-val {
  color: var(--text-0);
  font-weight: 600;
}
</style>
