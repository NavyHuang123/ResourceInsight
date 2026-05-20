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
      <div class="data-source-badge" :class="dataSourceClass" :title="dataSourceTip" @click="checkCrp">
        <span class="ds-dot"></span>
        <span class="ds-label">{{ dataSourceLabel }}</span>
      </div>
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
const dataSourceLabel = ref('数据源');
const dataSourceTip = ref('正在检测数据源…');

async function checkCrp() {
  if (crpChecking.value) return;
  crpChecking.value = true;
  dataSourceLabel.value = '检测中…';
  try {
    const status = await api.crpStatus();
    crpAvailable.value = !!status?.available;
    crpConnected.value = !!status?.connected;
    if (crpConnected.value) {
      dataSourceClass.value = 'ds-crp';
      dataSourceLabel.value = 'CRP';
      dataSourceTip.value = 'CRP 数据源已连接（计费用量/实新值，最准确）';
    } else if (crpAvailable.value) {
      dataSourceClass.value = 'ds-available';
      dataSourceLabel.value = 'CRP 就绪';
      dataSourceTip.value = 'CRP 浏览器可用，点击采集时将自动连接';
    } else {
      dataSourceClass.value = 'ds-yunxiao';
      dataSourceLabel.value = '云霄';
      dataSourceTip.value = `降级到云霄 OpenAPI（活跃量数据）。${status?.reason || ''}`;
    }
  } catch (_e) {
    dataSourceClass.value = 'ds-offline';
    dataSourceLabel.value = 'Mock';
    dataSourceTip.value = '无法连接后端，使用 Mock 数据';
  } finally {
    crpChecking.value = false;
  }
}

onMounted(() => {
  checkCrp();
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
  padding: 12px 20px;
  backdrop-filter: blur(14px);
  background: rgba(255, 255, 255, 0.85);
  border-bottom: 1px solid var(--border);
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 220px;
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

/* 数据源状态徽章 */
.data-source-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
  border: 1px solid var(--border);
  user-select: none;
}
.data-source-badge:hover {
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}
.ds-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.ds-label {
  white-space: nowrap;
}
/* CRP 已连接：绿色 */
.ds-crp {
  background: rgba(16, 185, 129, 0.1);
  border-color: rgba(16, 185, 129, 0.35);
  color: #059669;
}
.ds-crp .ds-dot {
  background: #10b981;
  box-shadow: 0 0 6px rgba(16, 185, 129, 0.6);
}
/* CRP 可用但未连接：蓝色 */
.ds-available {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.35);
  color: #2563eb;
}
.ds-available .ds-dot {
  background: #3b82f6;
  box-shadow: 0 0 6px rgba(59, 130, 246, 0.5);
}
/* 降级到云霄：橙色 */
.ds-yunxiao {
  background: rgba(245, 158, 11, 0.1);
  border-color: rgba(245, 158, 11, 0.35);
  color: #d97706;
}
.ds-yunxiao .ds-dot {
  background: #f59e0b;
  box-shadow: 0 0 6px rgba(245, 158, 11, 0.5);
}
/* 离线/Mock：灰色 */
.ds-offline {
  background: rgba(148, 163, 184, 0.1);
  border-color: rgba(148, 163, 184, 0.35);
  color: #64748b;
}
.ds-offline .ds-dot {
  background: #94a3b8;
}

.btn-refresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  font-size: 13px;
  border-radius: 999px;
  background: linear-gradient(135deg, #3b82f6, #8b5cf6);
  color: #fff;
  font-weight: 500;
  transition: transform 0.15s;
}
.btn-refresh:hover:not(:disabled) {
  transform: translateY(-1px);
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
  .btn-refresh {
    padding: 7px 10px;
    font-size: 12px;
  }
  .btn-refresh span:last-child {
    display: none;
  }
}
</style>
