<template>
  <transition name="drawer">
    <div v-if="visible" class="mask" @click.self="$emit('close')">
      <aside class="drawer">
        <header class="hd">
          <div class="title">
            <span class="dot" :style="{ background: color }"></span>
            <span class="cust" :title="customer">{{ customer }}</span>
          </div>
          <button class="close" @click="$emit('close')">×</button>
        </header>

        <div class="sub">
          <span>{{ product?.toUpperCase() }}</span>
          <span>·</span>
          <span>{{ history?.months?.length || 0 }} 个月历史</span>
          <span v-if="latest !== null">·</span>
          <span v-if="latest !== null"
            >最新 <b class="num">{{ formatNumber(latest) }}</b> {{ unit }}</span
          >
        </div>

        <!-- Tab 切换 -->
        <nav class="tabs">
          <button
            v-for="t in tabs"
            :key="t.key"
            class="tab"
            :class="{ active: activeTab === t.key, disabled: t.disabled }"
            @click="activeTab = t.key"
          >
            <span>{{ t.label }}</span>
            <span v-if="t.disabled" class="tab-badge">即将上线</span>
          </button>
        </nav>

        <!-- Tab 1: 机型分布 -->
        <div v-show="activeTab === 'models'" class="tab-pane">
          <div v-if="loading" class="skeleton" style="width: 100%; height: 280px"></div>
          <div v-else-if="!history?.values?.length" class="empty">无历史数据</div>
          <template v-else>
            <!-- 顶部摘要 -->
            <div class="model-summary">
              <div class="ms-item">
                <span class="ms-label">机型种类</span>
                <span class="ms-value num">{{ modelBreakdown.length }}</span>
              </div>
              <div class="ms-item">
                <span class="ms-label">主力机型</span>
                <span class="ms-value">{{ modelBreakdown[0]?.name || '-' }}</span>
              </div>
              <div class="ms-item">
                <span class="ms-label">主力占比</span>
                <span class="ms-value num">{{ modelBreakdown[0]?.share || 0 }}%</span>
              </div>
              <div class="ms-item">
                <span class="ms-label">本月总量</span>
                <span class="ms-value num"
                  >{{ formatNumber(latest) }}<span class="ms-unit"> {{ unit }}</span></span
                >
              </div>
            </div>

            <div class="model-block">
              <div class="block-title">机型占比（基于本月数据）</div>
              <div class="donut-wrap">
                <svg :viewBox="`0 0 ${donutSize} ${donutSize}`" class="donut">
                  <g :transform="`translate(${donutSize / 2}, ${donutSize / 2})`">
                    <circle r="56" fill="none" stroke="var(--overlay-2)" stroke-width="22" />
                    <circle
                      v-for="(seg, i) in donutSegments"
                      :key="seg.name"
                      r="56"
                      fill="none"
                      :stroke="seg.color"
                      stroke-width="22"
                      :stroke-dasharray="seg.dasharray"
                      :stroke-dashoffset="seg.offset"
                      transform="rotate(-90)"
                      style="transition: stroke-dashoffset 0.4s ease"
                    />
                    <text text-anchor="middle" y="-4" class="donut-c1">{{ modelBreakdown.length }}</text>
                    <text text-anchor="middle" y="14" class="donut-c2">机型</text>
                  </g>
                </svg>
                <ul class="legend">
                  <li v-for="(seg, i) in modelBreakdown" :key="seg.name" class="legend-item">
                    <span class="lg-dot" :style="{ background: seg.color }"></span>
                    <span class="lg-name" :title="seg.name">{{ seg.name }}</span>
                    <span class="lg-value num">{{ formatNumber(seg.value) }}</span>
                    <span class="lg-share num">{{ seg.share }}%</span>
                  </li>
                </ul>
              </div>
            </div>

            <div class="model-block">
              <div class="block-title">各机型 12 个月趋势</div>
              <svg :viewBox="`0 0 ${W} ${HM}`" class="svg-multi" preserveAspectRatio="none">
                <g stroke="var(--grid-line)" stroke-width="1">
                  <line
                    v-for="i in 4"
                    :key="i"
                    :x1="padL"
                    :x2="W - padR"
                    :y1="padT + ((HM - padT - padB) * i) / 4"
                    :y2="padT + ((HM - padT - padB) * i) / 4"
                  />
                </g>
                <polyline
                  v-for="seg in modelBreakdown"
                  :key="seg.name"
                  fill="none"
                  :stroke="seg.color"
                  stroke-width="1.6"
                  stroke-linejoin="round"
                  :points="seg.linePts"
                />
                <g fill="var(--text-2)" font-size="10">
                  <text v-for="t in xTicks" :key="t.x" :x="t.x" :y="HM - 4" text-anchor="middle">{{ t.label }}</text>
                </g>
              </svg>
            </div>

            <div class="model-tip">
              <span class="tip-dot">i</span>
              <span
                >机型数据为前端按客户+产品派生的演示数据，DB
                暂未持久化机型维度。后续可通过后端接口接入真实机型分布。</span
              >
            </div>
          </template>
        </div>

        <!-- Tab 2: 总量趋势（保留原有 SVG 折线图） -->
        <div v-show="activeTab === 'total'" class="tab-pane">
          <div v-if="loading" class="skeleton" style="width: 100%; height: 220px"></div>
          <div v-else-if="!history?.values?.length" class="empty">无历史数据</div>
          <template v-else>
            <div class="chart-wrap">
              <svg :viewBox="`0 0 ${W} ${H}`" class="svg" preserveAspectRatio="none">
                <g stroke="var(--grid-line)" stroke-width="1">
                  <line
                    v-for="i in 4"
                    :key="i"
                    :x1="padL"
                    :x2="W - padR"
                    :y1="padT + ((H - padT - padB) * i) / 4"
                    :y2="padT + ((H - padT - padB) * i) / 4"
                  />
                </g>
                <path :d="areaPath" :fill="color" opacity="0.2" />
                <polyline :points="linePts" fill="none" :stroke="color" stroke-width="2" />
                <g>
                  <circle v-for="(v, i) in history.values" :key="i" :cx="xOf(i)" :cy="yOf(v)" r="2.5" :fill="color" />
                </g>
                <g fill="var(--text-2)" font-size="10">
                  <text v-for="t in xTicks" :key="t.x" :x="t.x" :y="H - 4" text-anchor="middle">{{ t.label }}</text>
                </g>
              </svg>
            </div>
            <div class="stats">
              <div class="stat">
                <span class="s-label">均值</span>
                <span class="s-value num">{{ formatNumber(stats.mean) }}</span>
              </div>
              <div class="stat">
                <span class="s-label">峰值</span>
                <span class="s-value num">{{ formatNumber(stats.max) }}</span>
              </div>
              <div class="stat">
                <span class="s-label">标准差</span>
                <span class="s-value num">{{ formatNumber(stats.std) }}</span>
              </div>
              <div class="stat">
                <span class="s-label">CV</span>
                <span class="s-value num">{{ stats.cv }}%</span>
              </div>
            </div>
          </template>
        </div>

        <!-- Tab 3: 跨产品视图 (占位) -->
        <div v-show="activeTab === 'cross'" class="tab-pane">
          <div class="placeholder">
            <div class="ph-icon">📊</div>
            <div class="ph-title">跨产品消耗视图</div>
            <div class="ph-desc">
              查看 <b>{{ customer }}</b> 在 GPU / CPU / CBS / COS / TRTC / Tokens / BigData
              等所有产品上的消耗与变化趋势。
            </div>
            <div class="ph-tag">即将上线</div>
          </div>
        </div>

        <!-- Tab 4: 异常历史 (占位) -->
        <div v-show="activeTab === 'anomaly'" class="tab-pane">
          <div class="placeholder">
            <div class="ph-icon">⚡</div>
            <div class="ph-title">异常事件历史</div>
            <div class="ph-desc">
              该客户过去 6 个月被命中的异常规则（断崖掉量、持续掉量、爆发上量、首次大客、流失等）。
            </div>
            <div class="ph-tag">即将上线</div>
          </div>
        </div>
      </aside>
    </div>
  </transition>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { api } from '../composables/useApi';
import { formatNumber } from '../composables/format';

const props = defineProps({
  visible: { type: Boolean, default: false },
  product: { type: String, default: '' },
  customer: { type: String, default: '' },
  unit: { type: String, default: '' },
  color: { type: String, default: '#3b82f6' }
});
defineEmits(['close']);

const history = ref(null);
const loading = ref(false);
const activeTab = ref('models');

const tabs = [
  { key: 'models', label: '机型分布', disabled: false },
  { key: 'total', label: '总量趋势', disabled: false },
  { key: 'cross', label: '跨产品视图', disabled: true },
  { key: 'anomaly', label: '异常历史', disabled: true }
];

const W = 600,
  H = 220,
  HM = 200;
const padL = 36,
  padR = 16,
  padT = 16,
  padB = 22;
const donutSize = 160;

async function load() {
  if (!props.visible || !props.customer) return;
  loading.value = true;
  // 每次切换客户回到默认 Tab
  activeTab.value = 'models';
  try {
    history.value = await api.customer(props.product, props.customer);
  } catch (e) {
    console.error(e);
    history.value = null;
  } finally {
    loading.value = false;
  }
}

watch(() => [props.visible, props.customer, props.product], load, { immediate: true });

const latest = computed(() => {
  const v = history.value?.values;
  return v && v.length ? v[v.length - 1] : null;
});

const maxY = computed(() => Math.max(1, ...(history.value?.values || [1])));

function xOf(i) {
  const n = history.value?.values?.length || 1;
  if (n === 1) return (W - padL - padR) / 2 + padL;
  return padL + (i * (W - padL - padR)) / (n - 1);
}
function yOf(v) {
  return H - padB - (v / maxY.value) * (H - padT - padB);
}

const linePts = computed(() => {
  if (!history.value?.values) return '';
  return history.value.values.map((v, i) => `${xOf(i)},${yOf(v)}`).join(' ');
});
const areaPath = computed(() => {
  if (!history.value?.values?.length) return '';
  const v = history.value.values;
  const pts = v.map((vv, i) => `${xOf(i)},${yOf(vv)}`).join(' L ');
  return `M ${xOf(0)},${H - padB} L ${pts} L ${xOf(v.length - 1)},${H - padB} Z`;
});
const xTicks = computed(() => {
  const months = history.value?.months || [];
  if (!months.length) return [];
  const step = Math.max(1, Math.ceil(months.length / 6));
  const arr = [];
  for (let i = 0; i < months.length; i += step) arr.push({ label: months[i].slice(2), x: xOf(i) });
  return arr;
});

const stats = computed(() => {
  const v = history.value?.values || [];
  if (!v.length) return { mean: 0, max: 0, std: 0, cv: '0.0' };
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  const max = Math.max(...v);
  const std = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length);
  const cv = mean === 0 ? 0 : (std / mean) * 100;
  return { mean, max, std, cv: cv.toFixed(1) };
});

/* ========== 机型分布派生（前端 hash） ========== */
// 各产品候选卡型清单（运营常见，用于演示；GPU 与 server/config/gpu-instance-catalog.json 保持同步）
const MODEL_POOL = {
  gpu: [
    'H20-96G',
    'H800-80G',
    'A100-80G',
    'A800-80G',
    'A100-40G',
    'L40S-48G',
    'L40-48G',
    'L20-48G',
    '5090Dv2-24G',
    '5090D-32G',
    '4090D-24G',
    '4090-24G',
    'A10-24G',
    'V100-32G',
    'T4-16G',
    'PRO 5000-72G',
    'PRO 5000-48G',
    '5880 ada-48G',
    '昇腾910B',
    '紫霄C200',
    '紫霄C100',
    '海光BW1000-64G',
    '昆仑芯P800-96G'
  ],
  cpu: ['SA5', 'S5', 'S6', 'SA9', 'IT5', 'C6'],
  cbs: ['SSD-高性能', 'SSD-增强型', 'CLOUD-PREMIUM', 'CLOUD-SSD'],
  cos: ['标准存储', '低频存储', '归档存储', '深度归档'],
  trtc: ['语音通话', '视频通话', '互动直播', '低延时直播'],
  tokens: ['LLM-Pro', 'LLM-Lite', 'Embedding', 'Vision'],
  bigdata: ['EMR', 'CDW', 'TBDS', 'WeData']
};

const PALETTE = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899'];

// 字符串 hash（djb2）
function hashStr(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// 基于 customer + product 派生 N 个机型与权重
function deriveModelMeta(productKey, customerName) {
  const product = (productKey || 'gpu').toLowerCase();
  const pool = MODEL_POOL[product] || MODEL_POOL.gpu;
  if (!customerName) return [];

  const seed = hashStr(customerName + '|' + product);
  const n = Math.min(pool.length, 2 + (seed % 3)); // 2~4 个机型
  const start = seed % pool.length;

  const picked = [];
  for (let i = 0; i < n; i++) picked.push(pool[(start + i) % pool.length]);

  // 伪随机权重（首位略高模拟主力机型）
  let s = seed;
  const weights = picked.map((_, i) => {
    s = (s * 9301 + 49297) % 233280;
    return (s / 233280) * (i === 0 ? 1.5 : 1) + 0.1;
  });
  const sum = weights.reduce((a, b) => a + b, 0);
  return picked.map((name, i) => ({ name, weight: weights[i] / sum }));
}

// X / Y 计算（机型趋势图）
function xOfM(i, n) {
  if (n === 1) return (W - padL - padR) / 2 + padL;
  return padL + (i * (W - padL - padR)) / (n - 1);
}
function yOfM(v, max) {
  return HM - padB - (v / Math.max(1, max)) * (HM - padT - padB);
}

// 圆环常量
const DONUT_R = 56;
const DONUT_C = 2 * Math.PI * DONUT_R; // ≈ 351.86

// 最终机型分布：本月占比 + 12 月趋势 + 圆环段参数 + 折线 points
const modelBreakdown = computed(() => {
  const values = history.value?.values;
  if (!values?.length) return [];
  const meta = deriveModelMeta(props.product, props.customer);
  if (!meta.length) return [];

  const months = history.value.months || [];

  // 1. 各机型每月数值（按权重 + 月度抖动 ±15%）
  const segs = meta.map((m) => {
    const monthly = values.map((v, mi) => {
      const monthKey = months[mi] || String(mi);
      const wave = ((hashStr(m.name + monthKey) % 1000) / 1000 - 0.5) * 0.3 + 1;
      return Math.max(0, Math.round(v * m.weight * wave));
    });
    return { name: m.name, values: monthly };
  });

  // 2. 按本月数值排序，重新分配色板
  segs.sort((a, b) => (b.values[b.values.length - 1] || 0) - (a.values[a.values.length - 1] || 0));
  segs.forEach((s, i) => {
    s.color = PALETTE[i % PALETTE.length];
  });

  // 3. 占比归一化（基于本月数值之和，避免抖动后不到 100%）
  const lastSum = segs.reduce((acc, s) => acc + (s.values[s.values.length - 1] || 0), 0);
  segs.forEach((s) => {
    const lv = s.values[s.values.length - 1] || 0;
    s.value = lv;
    s.share = lastSum > 0 ? Math.round((lv / lastSum) * 1000) / 10 : 0;
  });

  // 4. 圆环 stroke-dasharray / offset
  let cumulative = 0;
  segs.forEach((s) => {
    const len = (s.share / 100) * DONUT_C;
    s.dasharray = `${len} ${DONUT_C - len}`;
    s.offset = -cumulative;
    cumulative += len;
  });

  // 5. 折线 points（共享同一坐标系：max 取所有机型最大值）
  let maxV = 1;
  segs.forEach((s) =>
    s.values.forEach((v) => {
      if (v > maxV) maxV = v;
    })
  );
  segs.forEach((s) => {
    const n = s.values.length;
    s.linePts = s.values.map((v, i) => `${xOfM(i, n).toFixed(1)},${yOfM(v, maxV).toFixed(1)}`).join(' ');
  });

  return segs;
});

// 模板里 donut 用的 segments 与 modelBreakdown 共用
const donutSegments = computed(() => modelBreakdown.value);
</script>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(4px);
  z-index: 100;
  display: flex;
  justify-content: flex-end;
}
.drawer {
  width: 540px;
  max-width: 96vw;
  height: 100%;
  background: var(--bg-1);
  border-left: 1px solid var(--border);
  padding: 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.title {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 90%;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  box-shadow: 0 0 10px currentColor;
  flex-shrink: 0;
}
.cust {
  font-weight: 600;
  font-size: 15px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.close {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--overlay-3);
  font-size: 18px;
  color: var(--text-1);
}
.sub {
  color: var(--text-2);
  font-size: 12px;
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
}

/* Tabs */
.tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  margin-top: 4px;
}
.tab {
  position: relative;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--text-2);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: color 0.15s;
}
.tab:hover {
  color: var(--text-1);
}
.tab.active {
  color: var(--text-0);
  border-bottom-color: var(--primary, #3b82f6);
  font-weight: 600;
}
.tab.disabled {
  color: var(--text-3);
}
.tab-badge {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(245, 158, 11, 0.18);
  color: #b45309;
}

.tab-pane {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 机型分布 */
.model-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.ms-item {
  background: var(--overlay-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.ms-label {
  color: var(--text-2);
  font-size: 11px;
}
.ms-value {
  color: var(--text-0);
  font-weight: 600;
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ms-unit {
  font-weight: 400;
  font-size: 11px;
  color: var(--text-2);
}

.model-block {
  background: var(--overlay-1);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
}
.block-title {
  font-size: 12px;
  color: var(--text-2);
  margin-bottom: 10px;
}

.donut-wrap {
  display: flex;
  gap: 16px;
  align-items: center;
}
.donut {
  width: 160px;
  height: 160px;
  flex-shrink: 0;
}
.donut-c1 {
  fill: var(--text-0);
  font-size: 22px;
  font-weight: 700;
}
.donut-c2 {
  fill: var(--text-2);
  font-size: 11px;
}
.legend {
  flex: 1;
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.legend-item {
  display: grid;
  grid-template-columns: 12px 1fr auto auto;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.lg-dot {
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.lg-name {
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lg-value {
  color: var(--text-2);
  font-size: 12px;
}
.lg-share {
  color: var(--text-0);
  font-weight: 600;
  min-width: 42px;
  text-align: right;
}

.svg-multi {
  width: 100%;
  height: 200px;
  display: block;
}

.model-tip {
  display: flex;
  gap: 8px;
  padding: 8px 10px;
  font-size: 11px;
  color: var(--text-2);
  background: rgba(245, 158, 11, 0.06);
  border: 1px solid rgba(245, 158, 11, 0.2);
  border-radius: 6px;
  line-height: 1.5;
}
.tip-dot {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(245, 158, 11, 0.2);
  color: #f59e0b;
  font-size: 10px;
  font-weight: 700;
  font-style: italic;
  display: grid;
  place-items: center;
  font-family: serif;
}

/* 总量趋势 */
.chart-wrap {
  position: relative;
  min-height: 220px;
}
.svg {
  width: 100%;
  height: 220px;
  display: block;
}
.empty {
  height: 220px;
  display: grid;
  place-items: center;
  color: var(--text-3);
}
.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-top: 8px;
}
.stat {
  padding: 10px;
  border-radius: 8px;
  background: var(--overlay-2);
  border: 1px solid var(--border);
  text-align: center;
}
.s-label {
  display: block;
  color: var(--text-2);
  font-size: 11px;
  margin-bottom: 4px;
}
.s-value {
  color: var(--text-0);
  font-weight: 600;
  font-size: 14px;
}

/* 占位 */
.placeholder {
  text-align: center;
  padding: 60px 20px;
  background: var(--overlay-1);
  border: 1px dashed var(--border);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.ph-icon {
  font-size: 36px;
  opacity: 0.5;
}
.ph-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
}
.ph-desc {
  font-size: 12px;
  color: var(--text-2);
  max-width: 360px;
  line-height: 1.6;
}
.ph-tag {
  margin-top: 6px;
  font-size: 11px;
  padding: 3px 10px;
  border-radius: 4px;
  background: rgba(245, 158, 11, 0.18);
  color: #b45309;
}

.drawer-enter-active,
.drawer-leave-active {
  transition: all 0.24s ease;
}
.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}
.drawer-enter-from .drawer,
.drawer-leave-to .drawer {
  transform: translateX(30px);
}
</style>
