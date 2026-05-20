/**
 * _validators 单元测试（任务 3.4.1）
 */
const {
  validateProduct,
  validateMonth,
  validateLimit,
  validateCustomer,
  validateMonths,
  validateMode,
  ValidationError,
  ERROR_CODES
} = require('./_validators');

describe('validateProduct', () => {
  it('白名单内通过', () => {
    expect(validateProduct('gpu')).toBe('gpu');
  });
  it('未知产品抛 UNKNOWN_PRODUCT', () => {
    try {
      validateProduct('xxx');
      throw new Error('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect(e.code).toBe(ERROR_CODES.UNKNOWN_PRODUCT);
      expect(e.status).toBe(400);
    }
  });
  it('空字符串 / undefined 抛错', () => {
    expect(() => validateProduct('')).toThrow(ValidationError);
    expect(() => validateProduct(null)).toThrow(ValidationError);
  });
});

describe('validateMonth', () => {
  it('合法 YYYY-MM 通过', () => {
    expect(validateMonth('2026-05')).toBe('2026-05');
  });
  it('为空 + required=false 返回 null', () => {
    expect(validateMonth('', { required: false })).toBeNull();
    expect(validateMonth(undefined)).toBeNull();
  });
  it('为空 + required=true 抛错', () => {
    expect(() => validateMonth('', { required: true })).toThrow(ValidationError);
  });
  it('错误格式抛 INVALID_MONTH', () => {
    try {
      validateMonth('2026/05');
      throw new Error('should throw');
    } catch (e) {
      expect(e.code).toBe(ERROR_CODES.INVALID_MONTH);
    }
  });
  it('月份越界（13）抛错', () => {
    expect(() => validateMonth('2026-13')).toThrow(ValidationError);
  });
});

describe('validateLimit', () => {
  it('范围内通过', () => {
    expect(validateLimit(10)).toBe(10);
    expect(validateLimit('20')).toBe(20);
  });
  it('为空走 fallback', () => {
    expect(validateLimit(undefined, { fallback: 5 })).toBe(5);
    expect(validateLimit('')).toBe(10);
  });
  it('超出范围抛错', () => {
    expect(() => validateLimit(0)).toThrow(ValidationError);
    expect(() => validateLimit(999)).toThrow(ValidationError);
  });
  it('非整数抛错', () => {
    expect(() => validateLimit('abc')).toThrow(ValidationError);
    expect(() => validateLimit(1.5)).toThrow(ValidationError);
  });
});

describe('validateCustomer', () => {
  it('正常字符串 trim 后返回', () => {
    expect(validateCustomer('  ABC  ')).toBe('ABC');
  });
  it('空字符串 + required=true 抛错', () => {
    expect(() => validateCustomer('')).toThrow(ValidationError);
  });
  it('空字符串 + required=false 返回 null', () => {
    expect(validateCustomer('', { required: false })).toBeNull();
  });
  it('超过 64 字符抛错', () => {
    expect(() => validateCustomer('x'.repeat(65))).toThrow(ValidationError);
  });
});

describe('validateMonths', () => {
  it('逗号分隔多月通过', () => {
    expect(validateMonths('2026-01,2026-02,2026-03')).toEqual(['2026-01', '2026-02', '2026-03']);
  });
  it('为空返回空数组', () => {
    expect(validateMonths('')).toEqual([]);
    expect(validateMonths(undefined)).toEqual([]);
  });
  it('单月格式错误抛 INVALID_MONTHS', () => {
    expect(() => validateMonths('2026-01,bad')).toThrow(ValidationError);
  });
  it('超过 max 抛错', () => {
    const list = Array.from({ length: 13 }, (_, i) => `2026-${String((i % 12) + 1).padStart(2, '0')}`).join(',');
    expect(() => validateMonths(list, { max: 12 })).toThrow(ValidationError);
  });
});

describe('validateMode', () => {
  it('在白名单内通过', () => {
    expect(validateMode('history', ['current', 'history'])).toBe('history');
  });
  it('不在白名单抛 INVALID_MODE', () => {
    expect(() => validateMode('xxx', ['a', 'b'])).toThrow(ValidationError);
  });
  it('空 + required=false 走 fallback', () => {
    expect(validateMode(null, ['a'], { fallback: 'a' })).toBe('a');
  });
});
