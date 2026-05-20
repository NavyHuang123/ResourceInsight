/**
 * 简易内存缓存（TTL）
 */
class TTLCache {
  constructor(defaultTtlMs = 60_000) {
    this.store = new Map();
    this.defaultTtl = defaultTtlMs;
  }
  get(key) {
    const item = this.store.get(key);
    if (!item) return undefined;
    if (item.expireAt < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return item.value;
  }
  set(key, value, ttlMs) {
    this.store.set(key, { value, expireAt: Date.now() + (ttlMs || this.defaultTtl) });
  }
  delete(key) {
    this.store.delete(key);
  }
  clear() {
    this.store.clear();
  }
  size() {
    return this.store.size;
  }
}

module.exports = new TTLCache(60_000);
