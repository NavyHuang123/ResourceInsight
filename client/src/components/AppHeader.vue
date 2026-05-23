<template>
  <header class="app-header">
    <div class="brand">
      <div class="logo-dot" aria-hidden="true"></div>
      <div class="brand-text">
        <div class="brand-title">ResourceInsight</div>
        <div class="brand-sub">多云产品资源消耗洞察</div>
      </div>
    </div>

    <nav class="tabs">
      <button
        v-for="p in products"
        :key="p.id"
        class="tab"
        :class="{ active: p.id === active }"
        :style="p.id === active ? { '--tab-color': p.color } : {}"
        @click="$emit('select', p.id)"
      >
        <span class="tab-dot" :style="{ background: p.color }"></span>
        <span>{{ p.name }}</span>
      </button>
    </nav>

    <div class="actions">
      <a class="btn-crp" href="https://crp.woa.com" target="_blank" :title="dataSourceTip" @click.prevent="checkCrp">
        <span class="crp-dot" :class="dataSourceClass"></span>
        <span>CRP 跳转</span>
      </a>
      <button class="btn-refresh" :disabled="loading" @click="$emit('refresh')">
        <span class="refresh-icon" :class="{ spinning: loading }">↻</span>
        <span>{{ loading ? '采集中...' : '数据采集' }}</span>
      </button>
    </div>
  </header>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../composables/useApi';

defineProps({
  products: { type: Array, default: () => [] },
  active: { type: String, default: '' },
  loading: { type: Boolean, default: false }
});
defineEmits(['select', 'refresh']);

const crpConnected = ref(false);
const crpAvailable = ref(false);
const crpChecking = ref(false);

const dataSourceClass = ref('ds-offline');
const dataSourceTip = ref('正在检测数据源…');

async function checkCrp() {
  if (crpChecking.value) return;
  crpChecking.value = true;
  try {
    const status = await api.crpStatus();
    crpAvailable.value = !!status?.available;
    crpConnected.value = !!status?.connected;
    if (crpConnected.value) {
      dataSourceClass.value = 'ds-crp';
      dataSourceTip.value = 'CRP 数据源已连接';
      window.open('https://crp.woa.com', '_blank');
    } else if (crpAvailable.value) {
      dataSourceClass.value = 'ds-available';
      dataSourceTip.value = 'CRP 可用，点击跳转';
      window.open('https://crp.woa.com', '_blank');
    } else {
      dataSourceClass.value = 'ds-yunxiao';
      dataSourceTip.value = `降级到云霄 OpenAPI。${status?.reason || ''}`;
      window.open('https://crp.woa.com', '_blank');
    }
  } catch (_e) {
    dataSourceClass.value = 'ds-offline';
    dataSourceTip.value = '无法连接后端';
    window.open('https://crp.woa.com', '_blank');
  } finally {
    crpChecking.value = false;
  }
}

onMounted(async () => {
  try {
    const status = await api.crpStatus();
    crpAvailable.value = !!status?.available;
    crpConnected.value = !!status?.connected;
    if (crpConnected.value) {
      dataSourceClass.value = 'ds-crp';
      dataSourceTip.value = 'CRP 数据源已连接';
    } else if (crpAvailable.value) {
      dataSourceClass.value = 'ds-available';
      dataSourceTip.value = 'CRP 可用';
    } else {
      dataSourceClass.value = 'ds-yunxiao';
      dataSourceTip.value = '降级到云霄';
    }
  } catch {
    dataSourceClass.value = 'ds-offline';
    dataSourceTip.value = '无法连接';
  }
});
</script>

<style scoped>
.app-header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 12px 24px;
  backdrop-filter: blur(14px);
  background: rgba(255, 255, 255, 0.92);
  border-bottom: 1px solid var(--border);
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 200px;
}
.logo-dot {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: conic-gradient(from 200deg, #3b82f6, #8b5cf6, #ec4899, #f59e0b, #10b981, #3b82f6);
  box-shadow: 0 4px 16px rgba(139, 92, 246, 0.4);
}
.brand-title {
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.4px;
}
.brand-sub {
  font-size: 11px;
  color: var(--text-2);
  margin-top: 2px;
}

.tabs {
  flex: 1;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
.tabs::-webkit-scrollbar {
  display: none;
}
.tab {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 999px;
  font-size: 13px;
  color: var(--text-1);
  border: 1px solid var(--border);
  background: var(--overlay-1);
  transition: all 0.2s;
}
.tab:hover {
  background: var(--surface-hover);
}
.tab.active {
  color: var(--text-0);
  font-weight: 600;
  background: color-mix(in srgb, var(--tab-color, var(--primary)) 18%, transparent);
  border-color: color-mix(in srgb, var(--tab-color, var(--primary)) 45%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--tab-color, var(--primary)) 30%, transparent) inset;
}
.tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.btn-crp {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  font-size: 13px;
  border-radius: 999px;
  background: #fff;
  border: 1px solid var(--border);
  color: var(--text-1);
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
  text-decoration: none;
}
.btn-crp:hover {
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  border-color: var(--primary);
  color: var(--primary);
}
.crp-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.crp-dot.ds-crp {
  background: #10b981;
  box-shadow: 0 0 6px rgba(16, 185, 129, 0.6);
}
.crp-dot.ds-available {
  background: #3b82f6;
  box-shadow: 0 0 6px rgba(59, 130, 246, 0.5);
}
.crp-dot.ds-yunxiao {
  background: #f59e0b;
  box-shadow: 0 0 6px rgba(245, 158, 11, 0.5);
}
.crp-dot.ds-offline {
  background: #94a3b8;
}

.btn-refresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  font-size: 13px;
  border-radius: 999px;
  background: linear-gradient(135deg, #f97316, #ef4444);
  color: #fff;
  font-weight: 500;
  transition: transform 0.15s;
  border: none;
}
.btn-refresh:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.4);
}
.refresh-icon {
  display: inline-block;
}
.refresh-icon.spinning {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 768px) {
  .app-header {
    padding: 10px 12px;
    gap: 12px;
  }
  .brand {
    min-width: auto;
  }
  .brand-sub {
    display: none;
  }
  .brand-title {
    font-size: 14px;
  }
  .btn-refresh,
  .btn-crp {
    padding: 7px 10px;
    font-size: 12px;
  }
}
</style>
