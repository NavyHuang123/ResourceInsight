/**
 * scheduler 单元测试
 * 覆盖：
 *   - 1.5.1 指数退避（1m/3m/9m，3 次封顶）
 *   - T-60  月初补跑上月数据
 *   - T-61  可观测性（日志含 started/done/costMs/records）
 *   - T-62  互斥锁（isSchedulerRunning）
 *   - previousMonth / isMonthStartWindow 工具函数
 *
 * 注：scheduler.js 内部使用 lazy require（lazyCollector / lazyDb），
 *     测试通过注入 opts.collectAll / opts.logInfo / opts.logError 完全跳过真实依赖。
 */
const {
  createScheduler,
  isSchedulerRunning,
  previousMonth,
  isMonthStartWindow,
  RETRY_DELAYS_MS,
  MAX_RETRY
} = require('./scheduler');

// ============================
// 工具函数测试
// ============================
describe('previousMonth()', () => {
  it('跨年回退：2026-01 → 2025-12', () => {
    expect(previousMonth(new Date(2026, 0, 15))).toBe('2025-12');
  });
  it('普通回退：2026-05 → 2026-04', () => {
    expect(previousMonth(new Date(2026, 4, 20))).toBe('2026-04');
  });
  it('3月回退：2026-03 → 2026-02', () => {
    expect(previousMonth(new Date(2026, 2, 1))).toBe('2026-02');
  });
});

describe('isMonthStartWindow()', () => {
  it('1 日在窗口内', () => {
    expect(isMonthStartWindow(new Date(2026, 4, 1, 3, 0))).toBe(true);
  });
  it('3 日在窗口内', () => {
    expect(isMonthStartWindow(new Date(2026, 4, 3, 23, 59))).toBe(true);
  });
  it('4 日不在窗口内', () => {
    expect(isMonthStartWindow(new Date(2026, 4, 4, 0, 0))).toBe(false);
  });
  it('15 日不在窗口内', () => {
    expect(isMonthStartWindow(new Date(2026, 4, 15))).toBe(false);
  });
});

// ============================
// 指数退避（1.5.1 原有测试）
// ============================
describe('createScheduler retry policy', () => {
  it('成功 tick 不触发重试', async () => {
    const collectAll = vi.fn().mockResolvedValue([{ ok: true, inserted: 10 }]);
    const sched = createScheduler({ collectAll, logInfo: () => {}, logError: () => {} });
    await sched.tick();
    expect(collectAll).toHaveBeenCalledTimes(1);
    expect(sched._state().retryCount).toBe(0);
  });

  it('失败后按 1m/3m/9m 调度重试，3 次后停止', async () => {
    const collectAll = vi.fn().mockRejectedValue(new Error('boom'));
    const scheduledDelays = [];
    const setTimeoutFn = (fn, ms) => {
      scheduledDelays.push(ms);
      return Promise.resolve().then(fn);
    };
    const logs = [];
    const sched = createScheduler({
      collectAll,
      setTimeoutFn,
      logInfo: (m) => logs.push(`info:${m}`),
      logError: (m) => logs.push(`error:${m}`)
    });
    await sched.tick();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    expect(scheduledDelays.slice(0, MAX_RETRY)).toEqual(RETRY_DELAYS_MS);
    expect(collectAll.mock.calls.length).toBe(1 + MAX_RETRY);
    expect(logs.some((l) => l.includes('retry exhausted'))).toBe(true);
  });

  it('enabled=false 时 start 直接返回 null', () => {
    const sched = createScheduler({ enabled: false, logInfo: () => {} });
    expect(sched.start()).toBeNull();
  });
});

// ============================
// T-60 月初补跑
// ============================
describe('T-60: monthlyBackfill（月初补跑）', () => {
  it('月初窗口内触发补跑，传入上月月份', async () => {
    const collectAll = vi.fn().mockResolvedValue([{ ok: true, inserted: 20 }]);
    const logs = [];
    const sched = createScheduler({
      collectAll,
      logInfo: (m) => logs.push(m),
      logError: (m) => logs.push(m),
      nowFn: () => new Date(2026, 5, 1, 3, 0) // 2026-06-01 03:00
    });

    await sched.monthlyBackfill();

    // 应调用 collectAll('2026-05')
    expect(collectAll).toHaveBeenCalledWith('2026-05');
    expect(logs.some((l) => l.includes('monthly-backfill started for 2026-05'))).toBe(true);
    expect(logs.some((l) => l.includes('monthly-backfill done for 2026-05'))).toBe(true);
  });

  it('非月初窗口不触发补跑', async () => {
    const collectAll = vi.fn().mockResolvedValue([]);
    const sched = createScheduler({
      collectAll,
      logInfo: () => {},
      logError: () => {},
      nowFn: () => new Date(2026, 4, 15) // 5 月 15 日
    });

    await sched.monthlyBackfill();
    expect(collectAll).not.toHaveBeenCalled();
  });

  it('同一上月不重复补跑', async () => {
    const collectAll = vi.fn().mockResolvedValue([{ ok: true, inserted: 10 }]);
    const sched = createScheduler({
      collectAll,
      logInfo: () => {},
      logError: () => {},
      nowFn: () => new Date(2026, 5, 2) // 6 月 2 日
    });

    await sched.monthlyBackfill();
    await sched.monthlyBackfill(); // 第二次

    expect(collectAll).toHaveBeenCalledTimes(1); // 只调用一次
    expect(sched._state().monthlyBackfillDone).toEqual(['2026-05']);
  });

  it('补跑失败不阻塞（不写入已完成集合）', async () => {
    const collectAll = vi.fn().mockRejectedValue(new Error('backfill err'));
    const logs = [];
    const sched = createScheduler({
      collectAll,
      logInfo: (m) => logs.push(m),
      logError: (m) => logs.push(m),
      nowFn: () => new Date(2026, 5, 1)
    });

    await sched.monthlyBackfill();

    expect(logs.some((l) => l.includes('monthly-backfill failed'))).toBe(true);
    // 失败后不标记为已完成，下次可重试
    expect(sched._state().monthlyBackfillDone).toEqual([]);
  });
});

// ============================
// T-61 可观测性
// ============================
describe('T-61: observability（可观测性日志）', () => {
  it('tick 成功时日志包含 started/done/records/costMs', async () => {
    const collectAll = vi.fn().mockResolvedValue([
      { ok: true, inserted: 30 },
      { ok: true, inserted: 15 },
      { ok: false, error: 'x' }
    ]);
    const logs = [];
    const sched = createScheduler({
      collectAll,
      logInfo: (m) => logs.push(m),
      logError: (m) => logs.push(m)
    });

    await sched.tick('test');

    expect(logs.some((l) => l.includes('auto-collect started [test]'))).toBe(true);
    expect(logs.some((l) => /auto-collect done.*ok=2\/3.*records=45.*costMs=\d+/.test(l))).toBe(true);
  });

  it('tick 失败时日志包含 failed/costMs', async () => {
    const collectAll = vi.fn().mockRejectedValue(new Error('test-fail'));
    const logs = [];
    const sched = createScheduler({
      collectAll,
      setTimeoutFn: () => {},
      logInfo: (m) => logs.push(m),
      logError: (m) => logs.push(m)
    });

    await sched.tick('test');

    expect(logs.some((l) => l.includes('auto-collect started [test]'))).toBe(true);
    expect(logs.some((l) => /auto-collect failed.*costMs=\d+/.test(l))).toBe(true);
  });
});

// ============================
// T-62 互斥锁
// ============================
describe('T-62: isSchedulerRunning（互斥锁）', () => {
  it('初始状态 isSchedulerRunning 为 false', () => {
    expect(isSchedulerRunning()).toBe(false);
  });

  it('tick 执行期间 isSchedulerRunning 为 true', async () => {
    let runningDuringCollect = false;
    const collectAll = vi.fn().mockImplementation(async () => {
      runningDuringCollect = isSchedulerRunning();
      return [{ ok: true, inserted: 5 }];
    });
    const sched = createScheduler({
      collectAll,
      logInfo: () => {},
      logError: () => {}
    });

    await sched.tick();

    expect(runningDuringCollect).toBe(true);
    // tick 完成后应恢复 false
    expect(isSchedulerRunning()).toBe(false);
  });

  it('tick 失败后 isSchedulerRunning 恢复为 false', async () => {
    const collectAll = vi.fn().mockRejectedValue(new Error('err'));
    const sched = createScheduler({
      collectAll,
      setTimeoutFn: () => {},
      logInfo: () => {},
      logError: () => {}
    });

    await sched.tick();
    expect(isSchedulerRunning()).toBe(false);
  });

  it('stop 后 isSchedulerRunning 为 false', async () => {
    const sched = createScheduler({
      collectAll: vi.fn().mockResolvedValue([]),
      logInfo: () => {},
      logError: () => {}
    });
    sched.stop();
    expect(isSchedulerRunning()).toBe(false);
  });
});

// ============================
// scheduledRun 综合
// ============================
describe('scheduledRun（综合调度：tick + 月初补跑）', () => {
  it('月初时依次执行 tick + monthlyBackfill', async () => {
    const callOrder = [];
    const collectAll = vi.fn().mockImplementation(async (month) => {
      callOrder.push(month || 'current');
      return [{ ok: true, inserted: 10 }];
    });
    const sched = createScheduler({
      collectAll,
      logInfo: () => {},
      logError: () => {},
      nowFn: () => new Date(2026, 5, 1) // 6月1日
    });

    await sched.scheduledRun('test');

    // 第一次调用无参数（当月），第二次传上月
    expect(callOrder).toEqual(['current', '2026-05']);
  });

  it('非月初时只执行 tick，不执行 backfill', async () => {
    const collectAll = vi.fn().mockResolvedValue([{ ok: true, inserted: 10 }]);
    const sched = createScheduler({
      collectAll,
      logInfo: () => {},
      logError: () => {},
      nowFn: () => new Date(2026, 4, 15) // 5月15日
    });

    await sched.scheduledRun('test');

    // 只调用一次（当月 tick）
    expect(collectAll).toHaveBeenCalledTimes(1);
  });
});
