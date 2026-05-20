<template>
  <div class="stat card" :style="{ '--accent': accent }">
    <div class="stat-icon">{{ icon }}</div>
    <div class="stat-body">
      <div class="stat-label">{{ label }}</div>
      <div class="stat-value">
        <template v-if="loading">
          <span class="skeleton" style="width: 80px; height: 28px; display: block" />
        </template>
        <template v-else>
          <span class="num stat-num">{{ value }}</span>
          <span v-if="suffix" class="stat-suffix">{{ suffix }}</span>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
defineProps({
  icon: { type: String, default: '·' },
  label: { type: String, default: '' },
  value: { type: [String, Number], default: '-' },
  suffix: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  accent: { type: String, default: '#3b82f6' }
});
</script>

<style scoped>
.stat {
  padding: 14px 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  position: relative;
  overflow: hidden;
}
.stat::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 15%, transparent), transparent 60%);
  pointer-events: none;
}
.stat-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--accent) 22%, transparent);
  color: var(--accent);
  font-size: 20px;
  font-weight: 600;
  flex-shrink: 0;
  position: relative;
  z-index: 1;
}
.stat-body {
  min-width: 0;
  flex: 1;
  position: relative;
  z-index: 1;
}
.stat-label {
  color: var(--text-2);
  font-size: 12px;
  margin-bottom: 4px;
}
.stat-value {
  display: flex;
  align-items: baseline;
  gap: 4px;
}
.stat-num {
  font-size: 22px;
  font-weight: 700;
  color: var(--text-0);
  letter-spacing: 0.5px;
  line-height: 1.1;
}
.stat-suffix {
  color: var(--text-2);
  font-size: 12px;
}

@media (max-width: 480px) {
  .stat {
    padding: 10px 12px;
    gap: 8px;
  }
  .stat-icon {
    width: 32px;
    height: 32px;
    font-size: 16px;
  }
  .stat-num {
    font-size: 18px;
  }
}
</style>
