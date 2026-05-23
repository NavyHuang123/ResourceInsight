<template>
  <div class="layout">
    <AppHeader
      :products="products"
      :active="activeProduct"
      :loading="refreshing"
      @select="onSelectProduct"
      @refresh="refreshAll"
    />

    <main class="main">
      <section class="top-bar">
        <div class="crumb">
          <span class="crumb-dot" :style="{ background: currentColor }"></span>
          <span class="crumb-name">{{ currentProductName }}</span>
          <span class="crumb-unit">（单位：{{ currentUnit }}）</span>
        </div>
        <MonthPicker :months="months" :value="selectedMonth" @change="onChangeMonth" />
      </section>

      <OverviewCards :overview="overview" :loading="loading.overview" :product="activeProduct" />

      <section class="grid-2">
        <TrendChart :trend="trend" :loading="loading.trend" :color="currentColor" />
        <Top10Donut
          :top="top10"
          :loading="loading.top"
          :color="currentColor"
          @select-customer="selectedCustomer = $event"
        />
      </section>

      <MonthlyChange :data="monthlyChange" :loading="loading.monthlyChange" :color="currentColor" />

      <CompareTable
        :data="compare"
        :unit="currentUnit"
        :loading="loading.compare"
        @select-customer="selectedCustomer = $event"
      />

      <RecentPurchases :product="activeProduct" :color="currentColor" @select-customer="selectedCustomer = $event" />

      <OperationMetrics
        :data="opMetrics"
        :loading="loading.opMetrics"
        @refresh="loadOpMetrics"
        @update:days="
          opMetricsDays = $event;
          loadOpMetrics();
        "
      />

      <AiInsight :product="activeProduct" :color="currentColor" @select-customer="selectedCustomer = $event" />

      <CustomerDrawer
        :visible="!!selectedCustomer"
        :product="activeProduct"
        :customer="selectedCustomer"
        :unit="currentUnit"
        :color="currentColor"
        @close="selectedCustomer = null"
      />
    </main>

    <footer class="foot">
      <span>ResourceInsight · 多云产品资源消耗洞察</span>
      <span class="foot-sep">·</span>
      <span>TOP 10 高消耗客户分析</span>
      <span class="foot-sep">·</span>
      <a :href="`/api/export/${activeProduct}`" target="_blank">导出当前产品 CSV</a>
    </footer>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { api } from './composables/useApi';
import AppHeader from './components/AppHeader.vue';
import MonthPicker from './components/MonthPicker.vue';
import OverviewCards from './components/OverviewCards.vue';
import TrendChart from './components/TrendChart.vue';
import Top10Donut from './components/Top10Donut.vue';
import MonthlyChange from './components/MonthlyChange.vue';
import CompareTable from './components/CompareTable.vue';
import RecentPurchases from './components/RecentPurchases.vue';
import AiInsight from './components/AiInsight.vue';
import OperationMetrics from './components/OperationMetrics.vue';
import CustomerDrawer from './components/CustomerDrawer.vue';

const products = ref([]);
const activeProduct = ref('gpu');
const months = ref([]);
const selectedMonth = ref('');

const overview = ref(null);
const top10 = ref(null);
const trend = ref(null);
const monthlyChange = ref([]);
const compare = ref(null);

const selectedCustomer = ref(null);
const refreshing = ref(false);
const loading = ref({
  overview: false,
  top: false,
  trend: false,
  monthlyChange: false,
  compare: false,
  opMetrics: false
});

// 运营指标
const opMetrics = ref(null);
const opMetricsDays = ref(90);

const currentProduct = computed(
  () => products.value.find((p) => p.id === activeProduct.value) || { name: '', unit: '', color: '#3b82f6' }
);
const currentProductName = computed(() => currentProduct.value.name);
const currentUnit = computed(() => currentProduct.value.unit);
const currentColor = computed(() => currentProduct.value.color || '#3b82f6');

async function loadProducts() {
  try {
    products.value = await api.products();
    if (products.value.length && !products.value.find((p) => p.id === activeProduct.value)) {
      activeProduct.value = products.value[0].id;
    }
  } catch (e) {
    console.error('products load failed', e);
  }
}

async function loadMonths() {
  try {
    months.value = await api.months(activeProduct.value);
    if (months.value.length) {
      selectedMonth.value = months.value[months.value.length - 1];
    } else {
      selectedMonth.value = '';
    }
  } catch (e) {
    console.error('months load failed', e);
  }
}

async function loadOverview() {
  loading.value.overview = true;
  try {
    overview.value = await api.overview(activeProduct.value, selectedMonth.value);
  } catch (e) {
    console.error(e);
  } finally {
    loading.value.overview = false;
  }
}

async function loadTop() {
  loading.value.top = true;
  try {
    top10.value = await api.top(activeProduct.value, { month: selectedMonth.value, n: 10 });
  } catch (e) {
    console.error(e);
  } finally {
    loading.value.top = false;
  }
}

async function loadTrend() {
  loading.value.trend = true;
  try {
    trend.value = await api.trend(activeProduct.value, 10);
  } catch (e) {
    console.error(e);
  } finally {
    loading.value.trend = false;
  }
}

async function loadMonthlyChange() {
  loading.value.monthlyChange = true;
  try {
    monthlyChange.value = await api.monthlyChange(activeProduct.value);
  } catch (e) {
    console.error(e);
  } finally {
    loading.value.monthlyChange = false;
  }
}

async function loadCompare() {
  loading.value.compare = true;
  try {
    const last3 = months.value.slice(-3);
    compare.value = await api.compare(activeProduct.value, last3, 10);
  } catch (e) {
    console.error(e);
  } finally {
    loading.value.compare = false;
  }
}

async function loadOpMetrics() {
  loading.value.opMetrics = true;
  try {
    opMetrics.value = await api.operationMetrics(opMetricsDays.value);
  } catch (e) {
    console.error('opMetrics load failed', e);
  } finally {
    loading.value.opMetrics = false;
  }
}

async function loadAll() {
  await loadMonths();
  await Promise.all([loadOverview(), loadTop(), loadTrend(), loadMonthlyChange(), loadCompare(), loadOpMetrics()]);
}

function onSelectProduct(id) {
  if (id === activeProduct.value) return;
  activeProduct.value = id;
  selectedCustomer.value = null;
}

function onChangeMonth(m) {
  selectedMonth.value = m;
  Promise.all([loadOverview(), loadTop()]);
}

async function refreshAll() {
  refreshing.value = true;
  try {
    await api.collectAll();
    await loadAll();
  } catch (e) {
    alert('采集失败：' + e.message);
  } finally {
    refreshing.value = false;
  }
}

watch(activeProduct, loadAll);

onMounted(async () => {
  await loadProducts();
  await loadAll();
});
</script>

<style>
.layout {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}
.main {
  flex: 1;
  max-width: 1200px;
  margin: 0 auto;
  padding: 22px 24px 32px;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.crumb {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 15px;
  font-weight: 600;
}
.crumb-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  box-shadow: 0 0 14px currentColor;
}
.crumb-name {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.5px;
}
.crumb-unit {
  color: var(--text-2);
  font-weight: 400;
  font-size: 13px;
}

.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}

.foot {
  padding: 16px 20px 32px;
  text-align: center;
  color: var(--text-3);
  font-size: 12px;
}
.foot a {
  color: var(--primary);
}
.foot-sep {
  margin: 0 8px;
}

@media (max-width: 900px) {
  .grid-2 {
    grid-template-columns: 1fr;
  }
  .main {
    padding: 14px 12px 20px;
    gap: 14px;
  }
}
</style>
