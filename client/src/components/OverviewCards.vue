<template>
  <section class="cards">
    <StatCard
      icon="Σ"
      :label="totalLabel"
      :value="formatNumber(overview?.total)"
      :suffix="overview?.unit"
      :loading="loading"
      theme="blue"
    />
    <StatCard
      icon="↑↑"
      label="环比"
      :value="
        overview?.mom === null || overview?.mom === undefined
          ? '-'
          : (overview.mom > 0 ? '+' : '') + overview.mom.toFixed(2)
      "
      suffix="%"
      :loading="loading"
      :theme="overview?.mom > 0 ? 'green' : overview?.mom < 0 ? 'orange' : 'green'"
    />
    <StatCard
      icon="↺"
      label="同比"
      :value="
        overview?.yoy === null || overview?.yoy === undefined
          ? '-'
          : (overview.yoy > 0 ? '+' : '') + overview.yoy.toFixed(2)
      "
      suffix="%"
      :loading="loading"
      :theme="overview?.yoy > 0 ? 'teal' : overview?.yoy < 0 ? 'orange' : 'teal'"
    />
    <StatCard
      icon="#"
      label="活跃客户数"
      :value="overview?.customers ?? '-'"
      suffix="家"
      :loading="loading"
      theme="purple"
    />
    <StatCard
      icon="★"
      label="TOP10 占比"
      :value="overview?.topShare?.toFixed(1) ?? '-'"
      suffix="%"
      :loading="loading"
      theme="orange"
    />
  </section>
  <div v-if="sourceInfo" class="source-hint">
    <span class="source-dot" :class="'src-' + sourceInfo.sourceType"></span>
    数据来源：{{ sourceInfo.sourceLabel }}
    <span v-if="sourceInfo.sourceNote" class="source-note">（{{ sourceInfo.sourceNote }}）</span>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, watch } from 'vue';
import StatCard from './StatCard.vue';
import { formatNumber } from '../composables/format';

const props = defineProps({
  overview: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  product: { type: String, default: 'gpu' }
});

const sourceInfo = ref(null);

async function loadSourceInfo() {
  try {
    const resp = await fetch('/api/data-source-info');
    if (!resp.ok) return;
    const json = await resp.json();
    if (json.ok && json.data) {
      const adapter = (json.data.adapters || []).find((a) => a.id === props.product);
      sourceInfo.value = adapter || null;
    }
  } catch {
    /* ignore */
  }
}

onMounted(loadSourceInfo);
watch(() => props.product, loadSourceInfo);

const totalLabel = computed(() => {
  if (sourceInfo.value?.sourceType === 'yunxiao-active') return '当月活跃使用量';
  if (sourceInfo.value?.sourceType === 'crp') return '当月存量';
  return '当月总消耗';
});
</script>

<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 14px;
}
.source-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-3);
  margin-top: -8px;
  padding-left: 2px;
}
.source-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  display: inline-block;
}
.src-crp {
  background: #10b981;
}
.src-yunxiao-active {
  background: #f59e0b;
}
.src-mock {
  background: #94a3b8;
}
.source-note {
  color: var(--text-3);
}
@media (max-width: 1100px) {
  .cards {
    grid-template-columns: repeat(3, 1fr);
  }
}
@media (max-width: 700px) {
  .cards {
    grid-template-columns: repeat(2, 1fr);
  }
}
@media (max-width: 480px) {
  .cards {
    grid-template-columns: 1fr;
  }
}
</style>
