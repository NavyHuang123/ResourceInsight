<template>
  <div class="stat" :class="'stat-' + theme">
    <div class="stat-icon-wrap">
      <span class="stat-icon">{{ icon }}</span>
    </div>
    <div class="stat-body">
      <div class="stat-label">{{ label }}</div>
      <div class="stat-value">
        <template v-if="loading">
          <span class="skeleton" style="width: 80px; height: 32px; display: block" />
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
  accent: { type: String, default: '#3b82f6' },
  theme: { type: String, default: 'blue' } // blue, green, teal, purple, orange
});
</script>

<style scoped>
.stat {
  padding: 18px 20px;
  display: flex;
  align-items: center;
  gap: 14px;
  position: relative;
  overflow: hidden;
  border-radius: 14px;
  border: none;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04);
}

/* 主题渐变背景 */
.stat-blue {
  background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 50%, #e0e7ff 100%);
}
.stat-green {
  background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 50%, #a7f3d0 100%);
}
.stat-teal {
  background: linear-gradient(135deg, #f0fdfa 0%, #ccfbf1 50%, #c4f0eb 100%);
}
.stat-purple {
  background: linear-gradient(135deg, #faf5ff 0%, #ede9fe 50%, #e9d5ff 100%);
}
.stat-orange {
  background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 50%, #fde68a 100%);
}

.stat-icon-wrap {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  position: relative;
  z-index: 1;
}
.stat-blue .stat-icon-wrap {
  background: rgba(59, 130, 246, 0.15);
  color: #3b82f6;
}
.stat-green .stat-icon-wrap {
  background: rgba(16, 185, 129, 0.15);
  color: #10b981;
}
.stat-teal .stat-icon-wrap {
  background: rgba(20, 184, 166, 0.15);
  color: #14b8a6;
}
.stat-purple .stat-icon-wrap {
  background: rgba(139, 92, 246, 0.15);
  color: #8b5cf6;
}
.stat-orange .stat-icon-wrap {
  background: rgba(245, 158, 11, 0.15);
  color: #f59e0b;
}

.stat-icon {
  font-size: 22px;
  font-weight: 700;
  line-height: 1;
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
  white-space: nowrap;
}
.stat-value {
  display: flex;
  align-items: baseline;
  gap: 4px;
}
.stat-num {
  font-size: 26px;
  font-weight: 700;
  color: var(--text-0);
  letter-spacing: 0.5px;
  line-height: 1.1;
}
.stat-suffix {
  color: var(--text-2);
  font-size: 13px;
  font-weight: 500;
}

@media (max-width: 480px) {
  .stat {
    padding: 12px 14px;
    gap: 10px;
  }
  .stat-icon-wrap {
    width: 36px;
    height: 36px;
  }
  .stat-icon {
    font-size: 18px;
  }
  .stat-num {
    font-size: 20px;
  }
}
</style>
