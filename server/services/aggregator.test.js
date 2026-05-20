/**
 * aggregator 单元测试（任务 3.2.1）
 * 覆盖 aggregateTopN / buildCompareMatrix
 */
// describe/it/expect 由 vitest globals 提供（vitest.config.js: globals=true）
const { aggregateTopN, buildCompareMatrix } = require('./aggregator');

describe('aggregateTopN', () => {
  it('正常 TOP-N + 其他聚合', () => {
    const rows = [
      { customer: 'A', value: 100 },
      { customer: 'B', value: 80 },
      { customer: 'C', value: 50 },
      { customer: 'D', value: 30 },
      { customer: 'E', value: 20 }
    ];
    const r = aggregateTopN(rows, 3);
    expect(r.top.length).toBe(3);
    expect(r.top[0].customer).toBe('A');
    expect(r.top[0].rank).toBe(1);
    expect(r.otherValue).toBe(50); // 30 + 20
    expect(r.total).toBe(280);
    expect(r.customersCount).toBe(5);
  });

  it('TOP-N 大于数据量时 otherValue=0', () => {
    const rows = [
      { customer: 'A', value: 10 },
      { customer: 'B', value: 5 }
    ];
    const r = aggregateTopN(rows, 10);
    expect(r.top.length).toBe(2);
    expect(r.otherValue).toBe(0);
  });

  it('空数据返回 0', () => {
    const r = aggregateTopN([], 10);
    expect(r.top).toEqual([]);
    expect(r.total).toBe(0);
    expect(r.otherValue).toBe(0);
    expect(r.customersCount).toBe(0);
  });

  it('null/undefined 输入安全', () => {
    expect(aggregateTopN(null, 5).total).toBe(0);
    expect(aggregateTopN(undefined, 5).top).toEqual([]);
  });

  it('单客户 ratio=1', () => {
    const r = aggregateTopN([{ customer: 'A', value: 50 }], 10);
    expect(r.top[0].ratio).toBeCloseTo(1, 5);
  });

  it('value=0 时 ratio=0 不报错', () => {
    const r = aggregateTopN(
      [
        { customer: 'A', value: 0 },
        { customer: 'B', value: 0 }
      ],
      5
    );
    expect(r.total).toBe(0);
    expect(r.top[0].ratio).toBe(0);
  });

  it('支持负数（特殊场景，如调账）', () => {
    const r = aggregateTopN(
      [
        { customer: 'A', value: 10 },
        { customer: 'B', value: -5 }
      ],
      5
    );
    expect(r.total).toBe(5);
    expect(r.top[0].customer).toBe('A');
    expect(r.top[1].customer).toBe('B');
  });

  it('rank 连续递增', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ customer: `C${i}`, value: 100 - i }));
    const r = aggregateTopN(rows, 5);
    expect(r.top.map((x) => x.rank)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('buildCompareMatrix', () => {
  it('多月对比矩阵以最后一月 TOP-N 为基准', () => {
    const data = [
      {
        month: '2026-01',
        rows: [
          { customer: 'A', value: 10 },
          { customer: 'B', value: 5 }
        ]
      },
      {
        month: '2026-02',
        rows: [
          { customer: 'A', value: 12 },
          { customer: 'B', value: 6 }
        ]
      },
      {
        month: '2026-03',
        rows: [
          { customer: 'B', value: 100 },
          { customer: 'A', value: 50 }
        ]
      }
    ];
    const m = buildCompareMatrix(data, 2);
    expect(m.months).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(m.customers).toEqual(['B', 'A']); // 按最后一月排序
    expect(m.matrix[0].values).toEqual([5, 6, 100]); // B
    expect(m.matrix[1].values).toEqual([10, 12, 50]); // A
  });

  it('客户在某月缺失补 0', () => {
    const data = [
      { month: '2026-01', rows: [{ customer: 'A', value: 10 }] },
      {
        month: '2026-02',
        rows: [
          { customer: 'A', value: 20 },
          { customer: 'B', value: 30 }
        ]
      }
    ];
    const m = buildCompareMatrix(data, 5);
    const bRow = m.matrix.find((r) => r.customer === 'B');
    expect(bRow.values).toEqual([0, 30]);
  });

  it('空输入返回空结构', () => {
    expect(buildCompareMatrix([], 5)).toEqual({ customers: [], months: [], matrix: [] });
  });
});
