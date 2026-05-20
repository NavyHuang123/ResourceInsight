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
}
.select {
  padding: 6px 30px 6px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-0);
  font-size: 13px;
  font-family: var(--font-num);
  cursor: pointer;
  appearance: none;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path fill='%2394a3b8' d='M5 6L0 0h10z'/></svg>");
  background-repeat: no-repeat;
  background-position: right 10px center;
}
.select:hover {
  background-color: var(--surface-hover);
}
</style>
