<template>
  <div class="picker">
    <label class="picker-label">月份：</label>
    <select class="select" :value="value" @change="onChange">
      <option v-for="m in months" :key="m" :value="m">{{ m }}</option>
      <option v-if="!months.length" value="">暂无数据</option>
    </select>
  </div>
</template>

<script setup>
defineProps({
  months: { type: Array, default: () => [] },
  value: { type: String, default: '' }
});
const emit = defineEmits(['change']);
function onChange(e) {
  emit('change', e.target.value);
}
</script>

<style scoped>
.picker {
  display: flex;
  align-items: center;
  gap: 8px;
}
.picker-label {
  color: var(--text-2);
  font-size: 13px;
  font-weight: 500;
}
.select {
  padding: 7px 32px 7px 14px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-0);
  font-size: 13px;
  font-family: var(--font-num);
  font-weight: 500;
  cursor: pointer;
  appearance: none;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path fill='%2364748b' d='M5 6L0 0h10z'/></svg>");
  background-repeat: no-repeat;
  background-position: right 12px center;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}
.select:hover {
  border-color: var(--primary);
}
.select:focus {
  outline: none;
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
}
</style>
