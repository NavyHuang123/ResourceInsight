<template>
  <div class="card mchange">
    <header class="chart-hd">
      <div class="card-title">
        <span class="dot" :style="{ background: color }"></span>
        月度总量变化（环比 / 同比）
      </div>
      <div class="legend">
        <span><span class="sq bar"></span>总量</span>
        <span><span class="sq line mom"></span>环比%</span>
        <span><span class="sq line yoy"></span>同比%</span>
      </div>
    </header>

    <div v-if="loading" class="skeleton" style="width: 100%; height: 220px"></div>
    <div v-else-if="!data?.length" class="empty">暂无数据</div>
    <div v-else class="body">
      <svg :viewBox="`0 0 ${W} ${H}`" class="svg" preserveAspectRatio="none">
        <!-- 柱 -->
        <g>
          <rect
            v-for="(d, i) in data"
            :key="'b' + i"
            :x="xOf(i) - bw / 2"
            :y="yTotal(d.total)"
            :width="bw"
            :height="H - padB - yTotal(d.total)"
            :fill="color"
            :opacity="hoverIdx === i ? 1 : 0.6"
            rx="2"
            style="transition: opacity 0.15s"
          />
        </g>
        <!-- 零轴 -->
        <line
          :x1="padL"
          :x2="W - padR"
          :y1="yPct(0)"
          :y2="yPct(0)"
          stroke="var(--grid-line-strong)"
          stroke-dasharray="2 2"
        />
        <!-- MoM 线 -->
        <polyline v-if="momLine" :points="momLine" fill="none" stroke="#34d399" stroke-width="1.8" />
        <!-- YoY 线 -->
        <polyline
          v-if="yoyLine"
          :points="yoyLine"
          fill="none"
          stroke="#fbbf24"
          stroke-width="1.8"
          stroke-dasharray="5 3"
        />
        <!-- 数据点 -->
        <g>
          <circle
            v-for="(d, i) in data"
            v-show="d.mom !== null"
            :key="'p-mom' + i"
            :cx="xOf(i)"
            :cy="yPct(d.mom)"
            r="2.5"
            fill="#34d399"
          />
          <circle
            v-for="(d, i) in data"
            v-show="d.yoy !== null"
            :key="'p-yoy' + i"
            :cx="xOf(i)"
            :cy="yPct(d.yoy)"
            r="2.5"
            fill="#fbbf24"
          />
        </g>
        <!-- X 月份 -->
        <g fill="var(--text-2)" font-size="10">
          <text v-for="t in xTicks" :key="t.x" :x="t.x" :y="H - 6" text-anchor="middle">{{ t.label }}</text>
        </g>
        <!-- Y1：左（总量） -->
        <g fill="var(--text-3)" font-size="10">
          <text v-for="t in y1Ticks" :key="'y1' + t.v" :x="padL - 6" :y="t.y + 3" text-anchor="end">{{ t.label }}</text>
        </g>
        <!-- Y2：右（百分比） -->
        <g fill="var(--text-3)" font-size="10">
          <text v-for="t in y2Ticks" :key="'y2' + t.v" :x="W - padR + 6" :y="t.y + 3" text-anchor="start">
            {{ t.label }}
          </text>
        </g>
        <!-- hit area -->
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
      <div v-if="hoverIdx >= 0" class="tip" :style="tipStyle">
        <div class="tip-hd">{{ data[hoverIdx].month }}</div>
        <div>
          总量：<b class="num">{{ formatNumber(data[hoverIdx].total) }}</b>
        </div>
        <div>
          环比：<b class="num" :class="momClass">{{ fmtPct(data[hoverIdx].mom) }}</b>
        </div>
        <div>
          同比：<b class="num" :class="yoyClass">{{ fmtPct(data[hoverIdx].yoy) }}</b>
        </div>
      </div>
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

const W = 640,
  H = 260;
const padL = 46,
  padR = 46,
  padT = 14,
  padB = 28;
const hoverIdx = ref(-1);

const maxTotal = computed(() => {
  const arr = props.data.map((d) => d.total || 0);
  return Math.max(1, ...arr);
});

const pctMax = computed(() => {
  const arr = [];
  for (const d of props.data) {
    if (d.mom !== null && d.mom !== undefined) arr.push(Math.abs(d.mom));
    if (d.yoy !== null && d.yoy !== undefined) arr.push(Math.abs(d.yoy));
  }
  return Math.max(20, ...arr, 10);
});

function xOf(i) {
  const n = props.data.length;
  if (n === 1) return (W - padL - padR) / 2 + padL;
  return padL + (i * (W - padL - padR)) / (n - 1);
}
function yTotal(v) {
  return H - padB - (v / maxTotal.value) * (H - padT - padB);
}
function yPct(v) {
  const mid = (H - padT - padB) / 2 + padT;
  const half = (H - padT - padB) / 2;
  return mid - (v / pctMax.value) * half;
}
const bandW = computed(() => (W - padL - padR) / Math.max(1, props.data.length - 1 || 1));
const bw = computed(() => Math.min(24, bandW.value * 0.55));

const momLine = computed(() => {
  const pts = props.data.map((d, i) => (d.mom !== null ? `${xOf(i)},${yPct(d.mom)}` : null)).filter(Boolean);
  return pts.length ? pts.join(' ') : null;
});
const yoyLine = computed(() => {
  const pts = props.data.map((d, i) => (d.yoy !== null ? `${xOf(i)},${yPct(d.yoy)}` : null)).filter(Boolean);
  return pts.length ? pts.join(' ') : null;
});

const xTicks = computed(() => {
  if (!props.data.length) return [];
  const step = Math.max(1, Math.ceil(props.data.length / 8));
  const arr = [];
  for (let i = 0; i < props.data.length; i += step) {
    arr.push({ label: props.data[i].month.slice(2), x: xOf(i) });
  }
  return arr;
});
const y1Ticks = computed(() => {
  const m = maxTotal.value;
  return [0, 0.5, 1].map((p) => ({ v: m * p, y: H - padB - (H - padT - padB) * p, label: formatNumber(m * p, 1) }));
});
const y2Ticks = computed(() => {
  const m = pctMax.value;
  return [-1, 0, 1].map((p) => ({ v: m * p, y: yPct(m * p), label: `${p > 0 ? '+' : ''}${(m * p).toFixed(0)}%` }));
});

const tipStyle = computed(() => {
  if (hoverIdx.value < 0) return { display: 'none' };
  const xPercent = (xOf(hoverIdx.value) / W) * 100;
  const onLeft = xPercent > 60;
  return {
    left: onLeft ? 'auto' : `${xPercent + 1}%`,
    right: onLeft ? `${100 - xPercent + 1}%` : 'auto',
    top: '8px'
  };
});

function fmtPct(v) {
  if (v === null || v === undefined) return '-';
  return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
}

const momClass = computed(() => {
  if (hoverIdx.value < 0) return '';
  const v = props.data[hoverIdx.value]?.mom;
  return v > 0 ? 'up' : v < 0 ? 'down' : '';
});
const yoyClass = computed(() => {
  if (hoverIdx.value < 0) return '';
  const v = props.data[hoverIdx.value]?.yoy;
  return v > 0 ? 'up' : v < 0 ? 'down' : '';
});
</script>

<style scoped>
.mchange {
  padding: 16px;
}
.chart-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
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
  gap: 12px;
  color: var(--text-2);
  font-size: 11px;
}
.legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.sq.bar {
  width: 10px;
  height: 10px;
  background: var(--primary);
  opacity: 0.6;
  border-radius: 1px;
}
.sq.line {
  width: 16px;
  height: 2px;
  background: currentColor;
  display: inline-block;
}
.sq.line.mom {
  background: #34d399;
}
.sq.line.yoy {
  background: #fbbf24;
}
.body {
  position: relative;
}
.svg {
  width: 100%;
  height: 260px;
  display: block;
}
.empty {
  height: 220px;
  display: grid;
  place-items: center;
  color: var(--text-3);
}
.tip {
  position: absolute;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  min-width: 140px;
  pointer-events: none;
  z-index: 4;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.15);
}
.tip-hd {
  font-weight: 600;
  margin-bottom: 4px;
  color: var(--text-0);
}
.tip .up {
  color: #059669;
}
.tip .down {
  color: #dc2626;
}
</style>
