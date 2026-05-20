/**
 * collector 单元测试（任务 3.2.4）
 * 覆盖：单产品成功 / 未知产品 / 互斥锁 / 批量
 */
const collector = require('./collector');

describe('collector.collectOne (mock 模式)', () => {
  it('采集 GPU 成功并写库', async () => {
    const r = await collector.collectOne('gpu', '2026-04');
    expect(r.product).toBe('gpu');
    expect(r.month).toBe('2026-04');
    expect(r.inserted).toBeGreaterThan(0);
    expect(r.mock).toBe(true);
  });

  it('未知产品抛 UNKNOWN_PRODUCT', async () => {
    await expect(collector.collectOne('not-exist', '2026-04')).rejects.toMatchObject({
      code: 'UNKNOWN_PRODUCT',
      status: 404
    });
  });

  it('同一产品并发触发，第二次抛 COLLECT_BUSY (409)', async () => {
    const p1 = collector.collectOne('cpu', '2026-04');
    // 同步触发第二次（此时 inProgress 还没释放）
    const p2 = collector.collectOne('cpu', '2026-04');
    const results = await Promise.allSettled([p1, p2]);
    const busy = results.find((r) => r.status === 'rejected' && r.reason?.code === 'COLLECT_BUSY');
    const ok = results.find((r) => r.status === 'fulfilled');
    expect(busy).toBeTruthy();
    expect(busy.reason.status).toBe(409);
    expect(ok).toBeTruthy();
  });

  it('collectAll 批量成功', async () => {
    const results = await collector.collectAll('2026-03');
    expect(results.length).toBeGreaterThan(0);
    const okList = results.filter((r) => r.ok);
    expect(okList.length).toBe(results.length); // 全部 mock 不应失败
  });

  it('collectOne 完成后释放锁，可再次触发', async () => {
    await collector.collectOne('cos', '2026-02');
    expect(collector.inProgress.has('cos')).toBe(false);
    const r = await collector.collectOne('cos', '2026-02');
    expect(r.inserted).toBeGreaterThan(0);
  });
});
