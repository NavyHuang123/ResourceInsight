export function formatNumber(v, digits = 2) {
  if (v === null || v === undefined || isNaN(v)) return '-';
  const n = Number(v);
  const abs = Math.abs(n);
  if (abs >= 1e8) return (n / 1e8).toFixed(digits) + '亿';
  if (abs >= 1e4) return (n / 1e4).toFixed(digits) + '万';
  return n.toFixed(digits);
}

export function formatPercent(v, digits = 2) {
  if (v === null || v === undefined || isNaN(v)) return '-';
  return Number(v).toFixed(digits) + '%';
}

export function changeLevel(v) {
  if (v === null || v === undefined) return 'flat';
  if (v > 0.5) return 'up';
  if (v < -0.5) return 'down';
  return 'flat';
}

export function prevMonthStr(m) {
  if (!m) return '';
  const [y, mm] = m.split('-').map(Number);
  const d = new Date(y, mm - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
