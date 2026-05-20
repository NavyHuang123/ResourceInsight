/**
 * TOP-N 聚合服务
 * 将某产品某月的客户消耗 list 聚合为 TOP-N + "其他"
 */

/**
 * @param {Array<{customer:string,value:number}>} rows  已按 value 降序或未排序皆可
 * @param {number} topN
 * @returns {{top:Array,otherValue:number,total:number,customersCount:number}}
 */
function aggregateTopN(rows, topN = 10) {
  const list = [...(rows || [])].sort((a, b) => b.value - a.value);
  const total = list.reduce((s, r) => s + (Number(r.value) || 0), 0);
  const top = list.slice(0, topN).map((r, i) => ({
    rank: i + 1,
    customer: r.customer,
    value: Number(r.value) || 0,
    ratio: total > 0 ? r.value / total : 0
  }));
  const otherValue = list.slice(topN).reduce((s, r) => s + (Number(r.value) || 0), 0);
  return {
    top,
    otherValue,
    total,
    customersCount: list.length
  };
}

/**
 * 对一组月份数据生成 "TOP-N 客户 x 多月" 的对比矩阵（用于 CompareTable）
 * @param {Array<{month:string, rows:Array<{customer,value}>}>} monthsData
 * @param {number} topN
 */
function buildCompareMatrix(monthsData, topN = 10) {
  // 以最后一个月的 TOP-N 客户为基准
  const ordered = [...monthsData].sort((a, b) => a.month.localeCompare(b.month));
  const baseline = ordered[ordered.length - 1];
  if (!baseline) return { customers: [], months: [], matrix: [] };
  const topCustomers = [...baseline.rows]
    .sort((a, b) => b.value - a.value)
    .slice(0, topN)
    .map((r) => r.customer);

  const months = ordered.map((d) => d.month);
  const matrix = topCustomers.map((cust) => {
    const series = ordered.map((d) => {
      const hit = d.rows.find((r) => r.customer === cust);
      return hit ? Number(hit.value) || 0 : 0;
    });
    return { customer: cust, values: series };
  });
  return { customers: topCustomers, months, matrix };
}

module.exports = { aggregateTopN, buildCompareMatrix };
