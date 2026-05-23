<template>
  <div class="card donut-card">
    <header class="chart-hd">
      <div class="card-title">
        <span class="dot" :style="{ background: color }"></span>
        TOP 10 客户占比
      </div>
      <div class="muted">{{ top?.month || '-' }}</div>
    </header>

    <div v-if="loading" class="loading">
      <div class="skeleton" style="width: 200px; height: 200px; border-radius: 50%; margin: 10px auto"></div>
    </div>
    <div v-else-if="!top?.top?.length" class="empty">暂无数据</div>
    <div v-else class="body">
      <!-- 环形图 -->
      <div class="donut-wrap">
        <svg viewBox="0 0 240 240" class="donut">
          <g transform="translate(120 120)">
            <circle r="90" fill="none" stroke="var(--overlay-2)" stroke-width="32" />
            <path
              v-for="(s, i) in slices"
              :key="s.customer"
              :d="s.path"
              :fill="colorOf(i, s.customer === '其他')"
              :opacity="hoverIdx === -1 || hoverIdx === i ? 1 : 0.35"
              @mouseenter="hoverIdx = i"
              @mouseleave="hoverIdx = -1"
              @click="emit('select-customer', s.customer)"
              style="cursor: pointer; transition: opacity 0.2s"
            />
            <text text-anchor="middle" dy="-10" fill="var(--text-2)" font-size="11">TOP 10 合计</text>
            <text text-anchor="middle" dy="18" fill="var(--text-0)" font-size="26" font-weight="700" class="num">
              {{ topShareLabel }}
            </text>
            <text text-anchor="middle" dy="40" fill="var(--text-3)" font-size="10">
              {{ formatNumber(topSum) }} / {{ formatNumber(total) }} {{ top?.unit }}
            </text>
          </g>
        </svg>
      </div>

      <!-- 排名列表 -->
      <ul class="rank-list">
        <li
          v-for="(r, i) in top.top"
          :key="r.customer"
          class="rank-item"
          :class="{ active: hoverIdx === i }"
          @mouseenter="hoverIdx = i"
          @mouseleave="hoverIdx = -1"
          @click="emit('select-customer', r.customer)"
        >
          <span class="rank-no" :class="rankNoClass(i)" :style="rankNoStyle(i)">{{ r.rank }}</span>
          <span class="rank-name" :title="r.customer">{{ r.customer }}</span>
          <span class="rank-val num">{{ formatNumber(r.value) }}</span>
          <span class="rank-pct num">{{ r.ratio.toFixed(1) }}%</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { formatNumber } from '../composables/format';

const props = defineProps({
  top: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  color: { type: String, default: '#3b82f6' }
});
const emit = defineEmits(['select-customer']);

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

// 排名号码样式
function rankNoClass(i) {
  if (i < 3) return 'rank-no-top';
  return '';
}
function rankNoStyle(i) {
  if (i < 3) return { background: palette[i] };
  return { background: 'var(--overlay-3)', color: 'var(--text-2)' };
}

const total = computed(() => props.top?.total || 0);
const topSum = computed(() => (props.top?.top || []).reduce((s, r) => s + r.value, 0));
const topShareLabel = computed(() => {
  if (!total.value) return '-';
  return ((topSum.value / total.value) * 100).toFixed(1) + '%';
});

// 环形扇形
const slices = computed(() => {
  if (!props.top?.top?.length) return [];
  const list = [...props.top.top.map((r) => ({ customer: r.customer, value: r.value }))];
  if (props.top.otherValue > 0) list.push({ customer: '其他', value: props.top.otherValue });
  const tot = list.reduce((s, r) => s + r.value, 0);
  if (tot === 0) return [];
  const rOuter = 106,
    rInner = 74;
  let startAngle = -Math.PI / 2;
  const result = [];
  for (const s of list) {
    const angle = (s.value / tot) * Math.PI * 2;
    const endAngle = startAngle + angle;
    const large = angle > Math.PI ? 1 : 0;
    const x1 = Math.cos(startAngle) * rOuter;
    const y1 = Math.sin(startAngle) * rOuter;
    const x2 = Math.cos(endAngle) * rOuter;
    const y2 = Math.sin(endAngle) * rOuter;
    const xi1 = Math.cos(endAngle) * rInner;
    const yi1 = Math.sin(endAngle) * rInner;
    const xi2 = Math.cos(startAngle) * rInner;
    const yi2 = Math.sin(startAngle) * rInner;
    const path = [
      `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      `A ${rOuter} ${rOuter} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
      `L ${xi1.toFixed(2)} ${yi1.toFixed(2)}`,
      `A ${rInner} ${rInner} 0 ${large} 0 ${xi2.toFixed(2)} ${yi2.toFixed(2)}`,
      'Z'
    ].join(' ');
    result.push({ customer: s.customer, value: s.value, path });
    startAngle = endAngle;
  }
  return result;
});
</script>

<style scoped>
.donut-card {
  padding: 18px;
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
  font-family: var(--font-num);
}

.loading,
.empty {
  height: 300px;
  display: grid;
  place-items: center;
  color: var(--text-3);
}

.body {
  display: grid;
  grid-template-columns: 220px 1fr;
  gap: 16px;
  align-items: start;
}
.donut-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
}
.donut {
  width: 220px;
  height: 220px;
  flex-shrink: 0;
}

.rank-list {
  list-style: none;
  padding: 0;
  margin: 0;
  max-height: 280px;
  overflow-y: auto;
}
.rank-item {
  display: grid;
  grid-template-columns: 26px 1fr auto auto;
  gap: 10px;
  align-items: center;
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s;
}
.rank-item:hover,
.rank-item.active {
  background: var(--overlay-3);
}
.rank-no {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  color: #fff;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 700;
}
.rank-no-top {
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
}
.rank-name {
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
}
.rank-val {
  color: var(--text-0);
  font-weight: 600;
  font-size: 12px;
}
.rank-pct {
  color: var(--text-2);
  min-width: 44px;
  text-align: right;
  font-size: 12px;
}

@media (max-width: 620px) {
  .body {
    grid-template-columns: 1fr;
  }
  .donut {
    width: 180px;
    height: 180px;
    margin: 0 auto;
  }
}
</style>
