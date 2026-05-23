<template>
  <div class="card mchange">
    <header class="chart-hd">
      <div class="card-title">
        <span class="dot" :style="{ background: color }"></span>
        月度总量变化（环比 / 同比）
      </div>
      <div class="legend">
        <span class="legend-item"><span class="sq bar"></span>总量</span>
        <span class="legend-item"><span class="sq line mom"></span>环比%</span>
        <span class="legend-item"><span class="sq line yoy"></span>同比%</span>
      </div>
    </header>

    <div v-if="loading" class="skeleton" style="width: 100%; height: 240px"></div>
    <div v-else-if="!data?.length" class="empty">暂无数据</div>
    <div v-else class="body">
      <svg :viewBox="`0 0 ${W} ${H}`" class="svg" preserveAspectRatio="xMidYMid meet">
        <!-- Y 网格线 -->
        <g stroke="var(--grid-line)" stroke-width="0.5">
          <line
            v-for="i in 3"
            :key="i"
            :x1="padL"
            :x2="W - padR"
            :y1="padT + ((H - padT - padB) * i) / 4"
            :y2="padT + ((H - padT - padB) * i) / 4"
          />
        </g>
        <!-- 柱状图 -->
        <g>
          <rect
            v-for="(d, i) in data"
            :key="'b' + i"
            :x="xOf(i) - bw / 2"
            :y="yTotal(d.total)"
            :width="bw"
            :height="Math.max(0, H - padB - yTotal(d.total))"
            :fill="`url(#barGrad-${i})`"
            :opacity="hoverIdx === i ? 1 : 0.75"
            rx="3"
            style="transition: opacity 0.15s"
          />
          <!-- 柱顶数值标签 -->
          <text
            v-if="hoverIdx === i"
            :x="xOf(i)"
            :y="yTotal(d.total) - 6"
            text-anchor="middle"
            fill="var(--text-1)"
            font-size="10"
            font-weight="600"
            class="num"
          >
            {{ formatNumber(d.total) }}
          </text>
        </g>
        <!-- 渐变定义 -->
        <defs>
          <linearGradient v-for="(d, i) in data" :key="'grad' + i" :id="`barGrad-${i}`" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" :stop-color="color" stop-opacity="0.9" />
            <stop offset="100%" :stop-color="color" stop-opacity="0.4" />
          </linearGradient>
        </defs>
        <!-- MoM 折线 -->
        <polyline
          v-if="momLine"
          :points="momLine"
          fill="none"
          stroke="#10b981"
          stroke-width="2"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <!-- YoY 折线 -->
        <polyline
          v-if="yoyLine"
          :points="yoyLine"
          fill="none"
          stroke="#f59e0b"
          stroke-width="2"
          stroke-dasharray="5 3"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <!-- 数据点 MoM -->
        <g>
          <circle
            v-for="(d, i) in data"
            v-show="d.mom !== null && d.mom !== undefined"
            :key="'p-mom' + i"
            :cx="xOf(i)"
            :cy="yPct(d.mom)"
            r="3"
            fill="#10b981"
            stroke="#fff"
            stroke-width="1.5"
          />
        </g>
        <!-- 数据点 YoY -->
        <g>
          <circle
            v-for="(d, i) in data"
            v-show="d.yoy !== null && d.yoy !== undefined"
            :key="'p-yoy' + i"
            :cx="xOf(i)"
            :cy="yPct(d.yoy)"
            r="3"
            fill="#f59e0b"
            stroke="#fff"
            stroke-width="1.5"
          />
        </g>
        <!-- 百分比标注（在hover点旁） -->
        <g v-if="hoverIdx >= 0">
          <text
            v-if="data[hoverIdx].mom !== null"
            :x="xOf(hoverIdx) + 8"
            :y="yPct(data[hoverIdx].mom) - 4"
            font-size="10"
            fill="#10b981"
            font-weight="600"
            class="num"
          >
            {{ fmtPct(data[hoverIdx].mom) }}
          </text>
          <text
            v-if="data[hoverIdx].yoy !== null"
            :x="xOf(hoverIdx) + 8"
            :y="yPct(data[hoverIdx].yoy) + 12"
            font-size="10"
            fill="#f59e0b"
            font-weight="600"
            class="num"
          >
            {{ fmtPct(data[hoverIdx].yoy) }}
          </text>
        </g>
        <!-- X 月份标签 -->
        <g fill="var(--text-2)" font-size="10">
          <text v-for="t in xTicks" :key="t.x" :x="t.x" :y="H - 6" text-anchor="middle">{{ t.label }}</text>
        </g>
        <!-- Y1：左侧（总量） -->
        <g fill="var(--text-3)" font-size="10">
          <text v-for="t in y1Ticks" :key="'y1' + t.v" :x="padL - 6" :y="t.y + 3" text-anchor="end">{{ t.label }}</text>
        </g>
        <!-- hit areas -->
        <rect
          v-for="(_, i) in data"
          :key="'hit' + i"
          :x="xOf(i) - bandW / 2"
          :y="padT"
          :width="bandW"
          :height="H - padT - padB"
          fill="transparent"
          @mouseenter="hoverIdx = i"
          @mouseleave="hoverIdx = -1"
        />
      </svg>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { formatNumber } from '../composables/format';

const props = defineProps({
  data: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  color: { type: String, default: '#3b82f6' }
});

const W = 700,
  H = 280;
const padL = 50,
  padR = 20,
  padT = 20,
  padB = 32;
const hoverIdx = ref(-1);

const maxTotal = computed(() => {
  const arr = props.data.map((d) => d.total || 0);
  return Math.max(1, ...arr) * 1.1;
});

const pctMax = computed(() => {
  const arr = [];
  for (const d of props.data) {
    if (d.mom !== null && d.mom !== undefined) arr.push(Math.abs(d.mom));
    if (d.yoy !== null && d.yoy !== undefined) arr.push(Math.abs(d.yoy));
  }
  return Math.max(20, ...arr, 10) * 1.1;
});

function xOf(i) {
  const n = props.data.length;
  if (n === 1) return (W - padL - padR) / 2 + padL;
  return padL + (i + 0.5) * ((W - padL - padR) / n);
}
function yTotal(v) {
  return H - padB - (v / maxTotal.value) * (H - padT - padB);
}
function yPct(v) {
  if (v === null || v === undefined) return H - padB;
  const mid = (H - padT - padB) / 2 + padT;
  const half = (H - padT - padB) / 2;
  return mid - (v / pctMax.value) * half;
}
const bandW = computed(() => (W - padL - padR) / Math.max(1, props.data.length));
const bw = computed(() => Math.min(32, bandW.value * 0.55));

const momLine = computed(() => {
  const pts = props.data
    .map((d, i) => (d.mom !== null && d.mom !== undefined ? `${xOf(i)},${yPct(d.mom)}` : null))
    .filter(Boolean);
  return pts.length >= 2 ? pts.join(' ') : null;
});
const yoyLine = computed(() => {
  const pts = props.data
    .map((d, i) => (d.yoy !== null && d.yoy !== undefined ? `${xOf(i)},${yPct(d.yoy)}` : null))
    .filter(Boolean);
  return pts.length >= 2 ? pts.join(' ') : null;
});

const xTicks = computed(() => {
  if (!props.data.length) return [];
  const step = Math.max(1, Math.ceil(props.data.length / 8));
  const arr = [];
  for (let i = 0; i < props.data.length; i += step) {
    arr.push({ label: props.data[i].month.slice(2), x: xOf(i) });
  }
  if (props.data.length > 1 && arr[arr.length - 1]?.label !== props.data[props.data.length - 1].month.slice(2)) {
    arr.push({ label: props.data[props.data.length - 1].month.slice(2), x: xOf(props.data.length - 1) });
  }
  return arr;
});
const y1Ticks = computed(() => {
  const m = maxTotal.value;
  return [0, 0.5, 1].map((p) => ({
    v: m * p,
    y: H - padB - (H - padT - padB) * p,
    label: formatNumber(m * p, 1)
  }));
});

function fmtPct(v) {
  if (v === null || v === undefined) return '-';
  return (v > 0 ? '+' : '') + v.toFixed(0) + '%';
}
</script>

<style scoped>
.mchange {
  padding: 18px;
}
.chart-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  flex-wrap: wrap;
  gap: 8px;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: 0 0 10px currentColor;
}
.legend {
  display: flex;
  gap: 16px;
  color: var(--text-2);
  font-size: 12px;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.sq.bar {
  width: 12px;
  height: 12px;
  background: var(--primary);
  opacity: 0.7;
  border-radius: 2px;
}
.sq.line {
  width: 18px;
  height: 2px;
  display: inline-block;
  border-radius: 1px;
}
.sq.line.mom {
  background: #10b981;
}
.sq.line.yoy {
  background: #f59e0b;
}
.body {
  position: relative;
}
.svg {
  width: 100%;
  height: 280px;
  display: block;
}
.empty {
  height: 240px;
  display: grid;
  place-items: center;
  color: var(--text-3);
}
</style>
