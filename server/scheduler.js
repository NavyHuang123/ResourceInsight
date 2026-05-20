/**
 * 轻量级定时采集器（不引入 cron 依赖，基于 setInterval + 月初补跑检查）
 *
 * T-1.5.1（指数退避）：失败时按 1m/3m/9m 间隔重试，3 次封顶
 * T-60（月初补跑）：每天检查是否为月初（1~3日），如果是则自动补跑上月数据
 * T-61（可观测性）：每次调度任务写 task_logs（开始/结束/耗时/记录数/错误）
 * T-62（互斥锁）：调度任务进行中暴露 isSchedulerRunning 标记，阻止一键采集
 */

/** 延迟拿 collector，避免单测 require('./scheduler') 时触发 database native 模块加载 */
function lazyCollector() {
  return require('./services/collector');
}

const SIX_HOURS = 6 * 60 * 60 * 1000;
const RETRY_DELAYS_MS = [60_000, 180_000, 540_000]; // 1m / 3m / 9m
const MAX_RETRY = RETRY_DELAYS_MS.length;

/** T-62: 调度器运行状态标志（一键采集时可查询此标记，如果为 true 则提示等待） */
let _schedulerRunning = false;

/** 查询调度器是否正在运行采集任务 */
function isSchedulerRunning() {
  return _schedulerRunning;
}

/** 延迟拿 db，避免单测 require('./scheduler') 触发 better-sqlite3 native 加载 */
function lazyDb() {
  return require('./database');
}

/**
 * 计算上个月的 YYYY-MM
 * @param {Date} [now] - 基准时间（默认当前）
 * @returns {string} 'YYYY-MM'
 */
function previousMonth(now) {
  const d = now || new Date();
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * 判断是否为月初补跑窗口（每月 1~3 日 03:00 前为补跑窗口）
 * @param {Date} [now]
 * @returns {boolean}
 */
function isMonthStartWindow(now) {
  const d = now || new Date();
  return d.getDate() >= 1 && d.getDate() <= 3;
}

/**
 * 创建一个调度器实例（便于单元测试注入 mock）
 * @param {object} opts
 * @param {(month?) => Promise<any[]>} [opts.collectAll]  默认 collector.collectAll
 * @param {(msg) => void} [opts.logInfo]
 * @param {(msg, detail) => void} [opts.logError]
 * @param {(fn, ms) => any} [opts.setTimeoutFn]
 * @param {(fn, ms) => any} [opts.setIntervalFn]
 * @param {number} [opts.intervalMs]
 * @param {boolean} [opts.enabled]
 * @param {() => Date} [opts.nowFn]  当前时间函数（测试可注入）
 */
function createScheduler(opts = {}) {
  const {
    collectAll = (month) => lazyCollector().collectAll(month),
    logInfo = (m) => lazyDb().writeLog({ task_type: 'scheduler', level: 'info', message: m }),
    logError = (m, d) => lazyDb().writeLog({ task_type: 'scheduler', level: 'error', message: m, detail: d }),
    setTimeoutFn = setTimeout,
    setIntervalFn = setInterval,
    intervalMs = Number(process.env.COLLECT_INTERVAL_MS) || SIX_HOURS,
    enabled = String(process.env.SCHEDULER_ENABLED || 'true').toLowerCase() === 'true',
    nowFn = () => new Date()
  } = opts;

  let retryCount = 0;
  let firstRunHandle = null;
  let intervalHandle = null;
  const retryHandles = new Set();
  /** 记录本进程生命周期内已补跑过的上月，避免重复补跑 */
  const _monthlyBackfillDone = new Set();

  /**
   * T-61: 带可观测性的 tick —— 记录开始/结束/耗时/结果
   * T-62: 执行期间设置 _schedulerRunning = true
   */
  async function tick(reason = 'scheduled') {
    const startAt = Date.now();
    _schedulerRunning = true;
    logInfo(`auto-collect started [${reason}]`);

    try {
      const r = await collectAll();
      const okCount = (r || []).filter((x) => x && x.ok).length;
      const totalRecords = (r || []).reduce((sum, x) => sum + (x && x.ok ? x.inserted || 0 : 0), 0);
      const costMs = Date.now() - startAt;
      logInfo(
        `auto-collect done [${reason}] ok=${okCount}/${(r || []).length} records=${totalRecords} costMs=${costMs}`
      );
      retryCount = 0; // 成功即重置
    } catch (e) {
      const costMs = Date.now() - startAt;
      logError(`auto-collect failed [${reason}] costMs=${costMs}: ${e.message}`, e.stack);
      scheduleRetry();
    } finally {
      _schedulerRunning = false;
    }
  }

  /**
   * T-60: 月初补跑 —— 如果当前在月初窗口内（1~3日），额外补跑上月完整数据
   * 同一个上月只补跑一次（进程级去重）
   */
  async function monthlyBackfill() {
    const now = nowFn();
    if (!isMonthStartWindow(now)) return;

    const lastMonth = previousMonth(now);
    if (_monthlyBackfillDone.has(lastMonth)) return;

    const startAt = Date.now();
    _schedulerRunning = true;
    logInfo(`monthly-backfill started for ${lastMonth}`);

    try {
      const r = await collectAll(lastMonth);
      const okCount = (r || []).filter((x) => x && x.ok).length;
      const totalRecords = (r || []).reduce((sum, x) => sum + (x && x.ok ? x.inserted || 0 : 0), 0);
      const costMs = Date.now() - startAt;
      logInfo(
        `monthly-backfill done for ${lastMonth} ok=${okCount}/${(r || []).length} records=${totalRecords} costMs=${costMs}`
      );
      _monthlyBackfillDone.add(lastMonth);
    } catch (e) {
      const costMs = Date.now() - startAt;
      logError(`monthly-backfill failed for ${lastMonth} costMs=${costMs}: ${e.message}`, e.stack);
      // 补跑失败不做重试（下次 tick 时会再触发一次检查）
    } finally {
      _schedulerRunning = false;
    }
  }

  function scheduleRetry() {
    if (retryCount >= MAX_RETRY) {
      logError(`auto-collect retry exhausted (${MAX_RETRY} attempts), giving up until next scheduled tick`);
      retryCount = 0;
      return;
    }
    const delay = RETRY_DELAYS_MS[retryCount];
    retryCount++;
    logInfo(`auto-collect retry scheduled #${retryCount} in ${delay}ms`);
    const h = setTimeoutFn(() => {
      retryHandles.delete(h);
      tick(`retry-${retryCount}`);
    }, delay);
    retryHandles.add(h);
  }

  /**
   * 综合 tick：先跑当月采集，然后检查月初补跑
   */
  async function scheduledRun(reason = 'scheduled') {
    await tick(reason);
    await monthlyBackfill();
  }

  function start() {
    if (!enabled) {
      logInfo('scheduler disabled');
      return null;
    }
    logInfo(`scheduler enabled intervalMs=${intervalMs}`);
    firstRunHandle = setTimeoutFn(() => scheduledRun('first-run'), 30_000);
    intervalHandle = setIntervalFn(() => scheduledRun('interval'), intervalMs);
    return { firstRun: firstRunHandle, timer: intervalHandle };
  }

  function stop() {
    if (firstRunHandle) clearTimeout(firstRunHandle);
    if (intervalHandle) clearInterval(intervalHandle);
    for (const h of retryHandles) clearTimeout(h);
    retryHandles.clear();
    retryCount = 0;
    _schedulerRunning = false;
  }

  return {
    start,
    stop,
    tick,
    monthlyBackfill,
    scheduledRun,
    _state: () => ({ retryCount, monthlyBackfillDone: [..._monthlyBackfillDone] })
  };
}

/** 进程级单例：保持向后兼容（server/index.js 直接调用 startScheduler()） */
function startScheduler() {
  const inst = createScheduler();
  return inst.start();
}

module.exports = {
  startScheduler,
  createScheduler,
  isSchedulerRunning,
  previousMonth,
  isMonthStartWindow,
  RETRY_DELAYS_MS,
  MAX_RETRY
};
