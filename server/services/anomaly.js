/**
 * 异常检测服务
 * 基于滚动 6 个月窗口的 3σ 原则判断当前值是否异常
 */

/**
 * @param {number[]} history  过去若干月的值（不含当前月）
 * @param {number} current
 */
function detectBy3Sigma(history, current) {
  if (!history || history.length < 3) {
    return { anomaly: false, level: 'normal', reason: 'insufficient-history', z: 0, mean: 0, std: 0 };
  }
  const n = history.length;
  const mean = history.reduce((s, v) => s + v, 0) / n;
  const variance = history.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance);
  if (std === 0) {
    if (current === mean) return { anomaly: false, level: 'normal', z: 0, mean, std };
    return { anomaly: true, level: 'major', reason: 'zero-variance-changed', z: Infinity, mean, std };
  }
  const z = (current - mean) / std;
  const absZ = Math.abs(z);
  let level = 'normal';
  let anomaly = false;
  if (absZ >= 3) {
    anomaly = true;
    level = 'critical';
  } else if (absZ >= 2) {
    anomaly = true;
    level = 'warning';
  }
  return { anomaly, level, z: Math.round(z * 100) / 100, mean, std };
}

/**
 * 环比变化率
 */
function computeMoM(previous, current) {
  if (!previous || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 10000) / 100; // 保留 2 位 %
}

/**
 * 同比变化率
 */
function computeYoY(sameMonthLastYear, current) {
  if (!sameMonthLastYear || sameMonthLastYear === 0) return null;
  return Math.round(((current - sameMonthLastYear) / sameMonthLastYear) * 10000) / 100;
}

module.exports = { detectBy3Sigma, computeMoM, computeYoY };
