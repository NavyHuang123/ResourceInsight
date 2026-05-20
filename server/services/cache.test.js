/**
 * cache 单元测试（任务 3.2.3）
 */
const cache = require('./cache');

describe('TTLCache', () => {
  beforeEach(() => {
    cache.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('set / get', () => {
    cache.set('k', 123);
    expect(cache.get('k')).toBe(123);
    expect(cache.size()).toBe(1);
  });

  it('未设置返回 undefined', () => {
    expect(cache.get('missing')).toBeUndefined();
  });

  it('TTL 过期自动清除', () => {
    vi.useFakeTimers();
    cache.set('k', 'v', 1000);
    expect(cache.get('k')).toBe('v');
    vi.advanceTimersByTime(1500);
    expect(cache.get('k')).toBeUndefined();
  });

  it('clear / delete', () => {
    cache.set('a', 1);
    cache.set('b', 2);
    cache.delete('a');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
    cache.clear();
    expect(cache.size()).toBe(0);
  });
});
