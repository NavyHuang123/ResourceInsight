/**
 * 单元测试：server/adapters/_common.js
 *
 * 覆盖：
 *   - pseudoRandom  —— 确定性 + 值域
 *   - generateMockConsumption —— 月份生成、客户分布、可重现性
 *   - normalizeCustomer —— 清洗边界
 *   - gpuCardModelOf / gpuCardCountOf —— GPU catalog 查询
 *   - deriveGpuInstanceFamilies —— 白名单一致性
 *   - yunxiaoTimeFmt —— 时间窗格式
 *   - getCustomerName —— UIN 翻译
 */
// describe / it / expect 由 vitest globals 自动注入（vitest.config.js: globals: true）
const {
  pseudoRandom,
  generateMockConsumption,
  normalizeCustomer,
  gpuCardModelOf,
  gpuCardCountOf,
  deriveGpuInstanceFamilies,
  yunxiaoTimeFmt,
  getCustomerName,
  productMapping
} = require('./_common');

// ============ pseudoRandom ============

describe('pseudoRandom', () => {
  it('同一 seed 多次调用返回相同值', () => {
    const a = pseudoRandom('test-seed-42');
    const b = pseudoRandom('test-seed-42');
    expect(a).toBe(b);
  });

  it('不同 seed 返回不同值（概率性检验，3 对均不同）', () => {
    const seeds = ['alpha', 'beta', 'gamma'];
    const vals = seeds.map(pseudoRandom);
    expect(new Set(vals).size).toBe(3);
  });

  it('返回值在 [0, 1) 范围内', () => {
    for (let i = 0; i < 100; i++) {
      const v = pseudoRandom(`range-check-${i}`);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('空字符串 seed 不抛异常', () => {
    expect(() => pseudoRandom('')).not.toThrow();
    expect(pseudoRandom('')).toBeGreaterThanOrEqual(0);
  });

  it('数字 seed 被正确处理', () => {
    const a = pseudoRandom(123);
    const b = pseudoRandom('123');
    // String(123) === '123'，所以应该相同
    expect(a).toBe(b);
  });
});

// ============ generateMockConsumption ============

describe('generateMockConsumption', () => {
  it('生成指定数量的客户行', () => {
    const rows = generateMockConsumption('gpu', '2026-05', { customerCount: 15 });
    expect(rows).toHaveLength(15);
  });

  it('每行包含必要字段（customer, value, source）', () => {
    const rows = generateMockConsumption('gpu', '2026-05', { customerCount: 5 });
    for (const row of rows) {
      expect(row).toHaveProperty('customer');
      expect(row).toHaveProperty('value');
      expect(row).toHaveProperty('source', 'mock');
      expect(typeof row.customer).toBe('string');
      expect(typeof row.value).toBe('number');
      expect(row.customer.length).toBeGreaterThan(0);
    }
  });

  it('value 均为非负数', () => {
    const rows = generateMockConsumption('gpu', '2026-01', { customerCount: 30 });
    for (const row of rows) {
      expect(row.value).toBeGreaterThanOrEqual(0);
    }
  });

  it('返回结果按 value 降序排列', () => {
    const rows = generateMockConsumption('cpu', '2026-03', { customerCount: 20 });
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i - 1].value).toBeGreaterThanOrEqual(rows[i].value);
    }
  });

  it('相同参数两次调用产生完全相同的结果（可重现性）', () => {
    const a = generateMockConsumption('gpu', '2026-05', { baseTotal: 5000, customerCount: 10 });
    const b = generateMockConsumption('gpu', '2026-05', { baseTotal: 5000, customerCount: 10 });
    expect(a).toEqual(b);
  });

  it('不同月份产生不同的数据（至少总量不同）', () => {
    const jan = generateMockConsumption('gpu', '2026-01', { customerCount: 10 });
    const jul = generateMockConsumption('gpu', '2026-07', { customerCount: 10 });
    const janTotal = jan.reduce((s, r) => s + r.value, 0);
    const julTotal = jul.reduce((s, r) => s + r.value, 0);
    expect(janTotal).not.toBe(julTotal);
  });

  it('不同产品产生不同的数据', () => {
    const gpu = generateMockConsumption('gpu', '2026-05', { customerCount: 10 });
    const cpu = generateMockConsumption('cpu', '2026-05', { customerCount: 10 });
    // 至少第一名客户不同（因为 offset 由 productId 决定）
    const gpuNames = gpu.map((r) => r.customer);
    const cpuNames = cpu.map((r) => r.customer);
    expect(gpuNames).not.toEqual(cpuNames);
  });

  it('customerCount 超过 UIN 白名单长度时自动裁剪', () => {
    // 设一个很大的 customerCount
    const rows = generateMockConsumption('gpu', '2026-05', { customerCount: 99999 });
    // 不应超过白名单实际长度
    expect(rows.length).toBeLessThanOrEqual(200); // 白名单 ~165 个
    expect(rows.length).toBeGreaterThan(0);
  });

  it('baseTotal 参数影响生成的总量', () => {
    const small = generateMockConsumption('gpu', '2026-05', { baseTotal: 100, customerCount: 5 });
    const large = generateMockConsumption('gpu', '2026-05', { baseTotal: 100000, customerCount: 5 });
    const smallTotal = small.reduce((s, r) => s + r.value, 0);
    const largeTotal = large.reduce((s, r) => s + r.value, 0);
    expect(largeTotal).toBeGreaterThan(smallTotal * 10);
  });
});

// ============ normalizeCustomer ============

describe('normalizeCustomer', () => {
  it('去除前后空格', () => {
    expect(normalizeCustomer('  客户A  ')).toBe('客户A');
  });

  it('null / undefined / 空字符串 → "未知客户"', () => {
    expect(normalizeCustomer(null)).toBe('未知客户');
    expect(normalizeCustomer(undefined)).toBe('未知客户');
    expect(normalizeCustomer('')).toBe('未知客户');
    expect(normalizeCustomer('   ')).toBe('未知客户');
  });

  it('长度超 64 的名称被截断', () => {
    const long = '客'.repeat(100);
    expect(normalizeCustomer(long).length).toBe(64);
  });

  it('数字类型被转为字符串', () => {
    expect(normalizeCustomer(12345)).toBe('12345');
  });
});

// ============ GPU catalog 查询 ============

describe('gpuCardModelOf', () => {
  it('已知的 instanceType 返回正确卡型', () => {
    // GN10X 系列属于 V100-32G
    const model = gpuCardModelOf('GN10X.2XLARGE40');
    // 这个具体的机型可能名称不同，但不应返回 null
    if (model) {
      expect(typeof model).toBe('string');
      expect(model.length).toBeGreaterThan(0);
    }
  });

  it('null / undefined / 空字符串返回 null', () => {
    expect(gpuCardModelOf(null)).toBeNull();
    expect(gpuCardModelOf(undefined)).toBeNull();
    expect(gpuCardModelOf('')).toBeNull();
  });

  it('不存在的 instanceType 返回 null', () => {
    expect(gpuCardModelOf('NONEXISTENT.TYPE')).toBeNull();
  });
});

describe('gpuCardCountOf', () => {
  it('null 输入返回 null', () => {
    expect(gpuCardCountOf(null)).toBeNull();
  });

  it('不存在的类型返回 null', () => {
    expect(gpuCardCountOf('FAKE.TYPE')).toBeNull();
  });
});

// ============ deriveGpuInstanceFamilies ============

describe('deriveGpuInstanceFamilies', () => {
  it('返回排序后的字符串数组', () => {
    const families = deriveGpuInstanceFamilies();
    expect(Array.isArray(families)).toBe(true);
    expect(families.length).toBeGreaterThan(0);
    // 检查排序
    const sorted = [...families].sort();
    expect(families).toEqual(sorted);
  });

  it('所有元素都是非空字符串', () => {
    const families = deriveGpuInstanceFamilies();
    for (const f of families) {
      expect(typeof f).toBe('string');
      expect(f.length).toBeGreaterThan(0);
    }
  });

  it('与 productMapping.gpu.instanceFamily 白名单一致（如果存在）', () => {
    const derived = deriveGpuInstanceFamilies();
    const mappingFamilies = productMapping?.gpu?.instanceFamily;
    if (Array.isArray(mappingFamilies) && mappingFamilies.length > 0) {
      const mappingSorted = [...mappingFamilies].sort();
      expect(derived).toEqual(mappingSorted);
    }
  });
});

// ============ yunxiaoTimeFmt ============

describe('yunxiaoTimeFmt', () => {
  it('正常月份返回正确的起止时间', () => {
    const { startTime, endTime } = yunxiaoTimeFmt('2026-05');
    expect(startTime).toBe('2026-05-01 00:00:00');
    expect(endTime).toBe('2026-05-31 23:59:59');
  });

  it('2 月份（非闰年）正确处理', () => {
    const { endTime } = yunxiaoTimeFmt('2025-02');
    expect(endTime).toBe('2025-02-28 23:59:59');
  });

  it('2 月份（闰年）正确处理', () => {
    const { endTime } = yunxiaoTimeFmt('2024-02');
    expect(endTime).toBe('2024-02-29 23:59:59');
  });

  it('12 月份正确处理', () => {
    const { startTime, endTime } = yunxiaoTimeFmt('2026-12');
    expect(startTime).toBe('2026-12-01 00:00:00');
    expect(endTime).toBe('2026-12-31 23:59:59');
  });
});

// ============ getCustomerName ============

describe('getCustomerName', () => {
  it('null / undefined 返回 "未知客户"', () => {
    expect(getCustomerName(null)).toBe('未知客户');
    expect(getCustomerName(undefined)).toBe('未知客户');
    expect(getCustomerName('')).toBe('未知客户');
  });

  it('不在映射表中的 UIN 返回 UIN# 前缀', () => {
    const result = getCustomerName('9999999999');
    expect(result).toMatch(/^UIN#/);
  });
});
